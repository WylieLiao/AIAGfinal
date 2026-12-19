# 專題規劃：Cloud Moodle MCP

> 最後更新：2026-12-19。期末報告日期確定後，請更新第 7 節的時程。

## 1. 題目與目標

**題目**：讓 AI Agent 透過雲端 MCP Server 安全地操作 Moodle 與 Google Calendar

**一句話目標**：使用者對 AI 說「幫我查詢下週的 Moodle 作業，並加入 Google Calendar」，AI 透過我們部署在 Google Cloud Run 的 MCP Server 自主完成，而且其他人無法存取這位使用者的資料。

**為什麼是資安題目**：原專案只在本機用 stdio 執行，信任邊界就是使用者自己的電腦。搬上雲端後，伺服器暴露在網際網路上，同時保管多位使用者的 Moodle token 與 Google 授權。這個專題的核心是**重新畫出信任邊界，並逐一驗證每道防線**。

### 範圍

| 做 | 不做 |
|---|---|
| 讀取課程、作業、公告、教材、成績 | 代寫或自動繳交作業（雲端版關閉所有 Moodle 寫入工具） |
| 作業截止日同步到 Google Calendar，可重複執行不重複建立 | 測驗作答（原專案本來就刻意不提供） |
| Streamable HTTP 遠端連線 | 對學校正式 Moodle 做任何攻擊測試 |
| OAuth 驗證、多使用者隔離、token 加密儲存 | 手機 App、網頁前端（除了 OAuth 必要的登入／綁定頁面） |
| Docker 化並部署到 Cloud Run | 處理學校帳號密碼（只接受使用者自己產生的 Moodle token） |

## 2. 原專案現況（2026-12 讀過原始碼確認）

可以直接沿用的部分：

- **Moodle Web Service 用戶端**：`src/client.rs`，支援 Moodle 3.7 到 5.x。
- **20 個 MCP 工具**：`src/tools/`。和我們需求直接相關的有 `list_courses`、`get_course_overview`（教材、作業、論壇列表）、`get_assignment`、`get_forum_discussions`（公告）、`get_grades`、`get_schedule`（截止日與行事曆事件，預設未來 30 天）。
- **安全開關已經存在**：`MOODLE_READ_ONLY=true` 會隱藏所有寫入工具（繳交作業、發文、傳訊息、上傳）；`MOODLE_DISABLE_TOOLS` 可以再關掉指定工具；`call_ws_function` 這個萬用呼叫工具預設就是關閉的。
- **台科大 SSO 登入**：`src/sso/ntust.rs`，用在本機產生 token。

需要改的部分：

- **只有 stdio 傳輸**：`src/main.rs` 的 `serve()` 用 `server.serve(stdio())` 啟動。
- **單一使用者設計**：`MoodleMcp` 在啟動時持有一個固定的 `MoodleClient`（`src/tools/mod.rs`），token 從環境變數或本機檔案讀取。多使用者時每個請求必須用該使用者自己的 client。
- **沒有 Dockerfile**，沒有任何 HTTP 或驗證程式碼。
- 部分工具會讀寫伺服器本機檔案（`download_file`、`upload_file`），在雲端沒有意義而且有風險，要關閉。

## 3. 系統架構

```mermaid
flowchart LR
    U[使用者] --> C[AI Client<br/>Claude Desktop / Claude Code]
    C -- "Streamable HTTP<br/>Authorization: Bearer 我們發的 token" --> S

    subgraph CR[Google Cloud Run]
        S[HTTP 層<br/>axum] --> A[驗證中介層<br/>驗 token、查出 user id]
        A --> M[MCP 層<br/>rmcp + 原專案工具]
        M --> CAL[Calendar 同步模組]
        S --> O[OAuth 端點<br/>/authorize /token /register<br/>/.well-known/*]
    end

    O -- 使用者登入 --> G[Google OAuth]
    M -- 該使用者自己的 Moodle token --> MD[(Moodle)]
    CAL -- 該使用者自己的 Google refresh token --> GC[(Google Calendar API)]
    A <--> FS[(Firestore<br/>加密後的 token)]
    SM[Secret Manager<br/>加密金鑰、OAuth client secret] --> CR
```

**關鍵設計原則**

1. **我們的伺服器自己發 token 給 AI Client**，不把 Google 的 token 直接交給 AI Client，也不把 AI Client 給的 token 轉送給 Moodle 或 Google。這是 MCP 規格明文要求的（禁止 token passthrough）。
2. **使用者身分只從驗證過的 token 取得**，任何工具參數都不能指定「要查哪個使用者」。
3. **雲端版預設唯讀**：Moodle 寫入工具全部關閉，唯一的寫入動作是「同步截止日到行事曆」，而且這個工具的介面很窄，AI 無法任意指定事件內容。

## 4. 七大工作項目設計

### 4.1 Moodle API 串接（沿用）

沿用 `src/client.rs`。我們要做的只有：

- 確認學校 Moodle 有開放 `moodle_mobile_app` web service，用 `cargo run -- whoami` 實測。
- 確認 `get_schedule` 回傳的作業截止日欄位（event id、course、timestart、名稱、連結），這是行事曆同步的資料來源。

### 4.2 MCP Tools（沿用 + 新增兩個）

沿用原專案工具。雲端模式啟用以下政策：

```text
MOODLE_READ_ONLY=true
MOODLE_DISABLE_TOOLS=download_file
MOODLE_ENABLE_WS_FUNCTION=false
```

新增的工具（放在 `src/tools/calendar_sync.rs`，`#[tool]` 方法照原專案規定寫在 `src/tools/mod.rs` 的單一 `#[tool_router]` 區塊）：

| 工具 | 參數 | 行為 |
|---|---|---|
| `sync_deadlines_to_calendar` | `days_ahead`（預設 7，上限 60）、`course_ids`（選填）、`dry_run`（預設 true） | 從 Moodle 取截止日，建立或更新 Google Calendar 事件。`dry_run=true` 只回傳預覽，不寫入 |
| `list_synced_events` | `days_ahead` | 列出我們建立過的事件，方便確認 |

**為什麼不提供通用的 `create_calendar_event`**：如果 AI 可以任意指定事件標題、時間、參加者，作業內容裡的 prompt injection 就能讓 AI 建出釣魚邀請或亂改行事曆。窄介面讓事件內容只能來自 Moodle 的結構化資料，這是我們的防禦之一。

### 4.3 Google Calendar 整合與去重

**授權範圍（最小權限）**：優先使用 `https://www.googleapis.com/auth/calendar.app.created`，這個 scope 只能管理「本應用程式自己建立的行事曆」，碰不到使用者其他的行事曆。第一次同步時建立一個名為「Moodle 作業」的次要行事曆，之後所有事件都放在裡面。如果這個 scope 實作上遇到問題，退回 `calendar.events`。（開工前請先到 Google 官方文件確認 scope 名稱與行為。）

**去重機制**：Google Calendar 允許建立事件時自己指定事件 ID（字元限 `a-v` 與 `0-9`，長度 5 到 1024）。

```text
event_id = hex( SHA-256( google_sub + "|" + moodle_site + "|" + moodle_event_id ) )[0..40]
```

十六進位只用到 `0-9a-f`，符合格式限制。流程：

1. `events.insert`，帶上自訂的 `id`。
2. 回傳 **409 Conflict** 代表事件已存在 → 改用 `events.patch` 更新標題、時間、描述（截止日被老師改了也會同步）。
3. 被使用者刪除的事件，Google 仍保留同 ID 的 `cancelled` 狀態，insert 也會 409，patch 時要把 `status` 設回 `confirmed`。（要不要復原被刪的事件是設計選擇，建議預設**不復原**，尊重使用者的刪除。）
4. 事件的 `extendedProperties.private` 存 `moodle_event_id`、`moodle_course_id`，供 `list_synced_events` 查詢。

**事件內容**：標題固定格式 `[課程簡稱] 作業名稱`，描述只放 Moodle 作業連結。Moodle 來的文字要先去掉 HTML 並截斷長度。

### 4.4 遠端連線：Streamable HTTP

- 在 `Cargo.toml` 為 rmcp 開啟 Streamable HTTP 伺服器的 feature（rmcp 文件中的 `transport-streamable-http-server`，名稱以實際版本為準），加入 `axum`。
- 新增子命令 `moodle-mcp serve-http`，**保留** `moodle-mcp` / `moodle-mcp serve` 走 stdio，原有測試和用法不受影響。
- 端點：`POST/GET/DELETE /mcp`；監聽 `0.0.0.0:$PORT`（Cloud Run 會給 `PORT` 環境變數）。
- **驗證 `Origin` 標頭**，拒絕不在允許清單的來源，防止 DNS rebinding（MCP 規格對 HTTP 傳輸的安全要求）。
- **Session 與 Cloud Run 的衝突**：rmcp 預設的 session 存在記憶體裡，Cloud Run 有多個 instance 時，請求可能落到沒有該 session 的 instance。兩種解法擇一：
  - 開發期：`--max-instances=1`，最簡單。
  - 正式：改用 stateless 模式（每個請求獨立處理），身分完全由 Bearer token 決定。

### 4.5 身分驗證：OAuth

分兩階段，確保第 1 階段就能 demo：

**階段 A：靜態 Bearer Token（第 1 週，單人版）**

- 伺服器從 Secret Manager 讀一把隨機產生的 API key，請求沒帶 `Authorization: Bearer <key>` 一律回 401。
- 比對用 constant-time 比較，避免 timing attack。
- Claude Code 可以這樣連：`claude mcp add --transport http moodle https://<服務網址>/mcp --header "Authorization: Bearer <key>"`
- 這階段 Moodle token 也放 Secret Manager，只服務一位使用者。

**階段 B：完整 OAuth 2.1（第 2 週起，多使用者版）**

依照 MCP Authorization 規格，我們的伺服器同時扮演：

- **Resource Server**：提供 `/.well-known/oauth-protected-resource`（RFC 9728），沒帶 token 時回 `401` 並在 `WWW-Authenticate` 指出 metadata 位置。
- **Authorization Server**：提供 `/.well-known/oauth-authorization-server`（RFC 8414）、`/register`（動態用戶端註冊，RFC 7591）、`/authorize`、`/token`，**強制 PKCE（S256）**。
- `/authorize` 實際上把使用者導去 **Google 登入**（同時請求 Calendar scope，`access_type=offline` 拿 refresh token）。Google 回來後，我們發自己的 access token（短效 JWT，例如 1 小時）和 refresh token 給 AI Client。

我們發的 JWT 內容與驗證：

| 欄位 | 值 | 驗證 |
|---|---|---|
| `iss` | 我們的伺服器網址 | 必須相符 |
| `aud` | `https://<服務網址>/mcp` | **必須相符**，防止拿別的服務的 token 來用 |
| `sub` | Google 帳號的 `sub` | 用來查使用者資料 |
| `exp` | 1 小時後 | 過期拒絕 |

**綁定 Moodle token**：第一次登入後顯示 `/connect` 頁面，使用者貼上自己的 Moodle token（取得方式：Moodle 個人設定 → 安全金鑰，或用原專案的 `moodle-mcp auth` 在本機產生）。伺服器先用 `core_webservice_get_site_info` 驗證 token 有效，再加密儲存。**我們不收學校帳號密碼。**

> 為什麼不直接用 Google 當 Authorization Server？因為 Google 不支援動態用戶端註冊，而 Claude 等 MCP Client 需要它；而且直接把 Google token 交給 AI Client 等於 token passthrough。自己做一層薄薄的 Authorization Server 是 MCP 官方範例常見的做法。如果時間不夠，可以評估現成的服務（例如 Auth0、Stytch），但要確認它支援 MCP 需要的動態註冊。

### 4.6 多使用者資料隔離

- **儲存**：Firestore 集合 `users/{google_sub}`，欄位：`moodle_site`、`moodle_token_ct`（密文）、`google_refresh_token_ct`（密文）、`calendar_id`、`created_at`。
- **加密**：AES-256-GCM，金鑰放 Secret Manager（進階：改用 Cloud KMS 做 envelope encryption）。把 `google_sub` 當成 AEAD 的 associated data，這樣**就算有人把 A 的密文複製到 B 的資料列，也解不開**。
- **程式結構**：把 `MoodleMcp` 持有單一 `MoodleClient` 改成持有一個 `ClientResolver`。每次工具呼叫，從 rmcp 的 `RequestContext` 取得驗證中介層放進去的 `user_id`，再拿該使用者的 `MoodleClient`（以 user id 為 key 做短時間快取）。
- **Session 綁定**：stateful 模式下，`Mcp-Session-Id` 必須綁定建立它的使用者，別人的 token 帶著這個 session id 要被拒絕。
- 原專案的 site info、課程清單快取（`site_cache`、`courses_cache`）是**全域**的，改成多使用者時**一定要改成以使用者區分**，否則 A 會看到 B 的課程。這是最容易漏掉的越權漏洞，要寫測試。

### 4.7 雲端部署：Docker + Cloud Run

詳細步驟在 [DEPLOY.md](DEPLOY.md)。重點：

- 多階段 Dockerfile：`rust` 映像編譯，`distroless` 映像執行，不含 shell，以非 root 使用者執行。
- 區域選 `asia-east1`（彰化）。
- 機密全部用 Secret Manager 掛成環境變數，不寫進映像檔或 repo。
- Cloud Run 專用的 service account 只給 `Secret Manager Secret Accessor` 和 `Cloud Datastore User`。
- 成本：`--min-instances=0`、`--max-instances=1`，demo 規模應該在免費額度內。記得設預算警示。

### 4.8 系統測試

- **功能測試**：沿用原專案的離線測試（`wiremock` 模擬 Moodle）。新增：Calendar 同步用 `wiremock` 模擬 Google API，測 insert、409 後 patch、cancelled 事件。
- **資安測試**：見 [SECURITY_TESTS.md](SECURITY_TESTS.md)。
- **AI Agent 端到端測試**：準備 10 句自然語言需求（例如「下週有哪些作業」「把資安課的作業加到行事曆」「同步一次後再同步一次」），記錄 AI 是否呼叫正確工具、結果是否正確，做成成功率表格放進報告。

## 5. 測試用 Moodle 環境

- **資安攻擊測試一律用自架的 Moodle**（Docker 版，例如 Bitnami Moodle 映像），自己建課程、作業、測試帳號，在作業說明裡放 prompt injection 測試內容。
- 學校 Moodle 只用自己的帳號做**唯讀**功能展示，不放任何惡意內容，不做壓力測試。

## 6. 分工建議（四人版）

| 角色 | 負責 | 主要檔案 |
|---|---|---|
| A：傳輸與部署 | Streamable HTTP、Dockerfile、Cloud Run、Secret Manager | `src/main.rs`、`src/http/`、`Dockerfile`、`deploy/` |
| B：身分驗證 | OAuth 端點、JWT、PKCE、Moodle token 綁定頁 | `src/auth_server/` |
| C：資料與行事曆 | Firestore、加密、多使用者 `ClientResolver`、Calendar 同步 | `src/store/`、`src/tools/calendar_sync.rs` |
| D：資安測試與報告 | 自架 Moodle、威脅模型、攻擊腳本、E2E 測試、簡報、demo 彩排 | `docs/project/`、`tests/security/` |

三人組的話，D 的工作由三人平分，每人負責測自己模組的攻擊案例。D 不是「最後才開始」，第 1 週就要架好測試 Moodle，並和 A、B、C 一起把測試案例寫成程式。

## 7. 時程（以五週規劃，請依實際報告日期調整）

| 週次 | 目標 | 完成的定義 |
|---|---|---|
| 第 1 週 | Streamable HTTP + 靜態 Bearer Token + Docker，本機用 Claude Code 連上 | `claude mcp add --transport http` 後能呼叫 `get_schedule` |
| 第 2 週 | 部署到 Cloud Run；OAuth 骨架；Firestore 加密儲存 | 雲端網址可連；沒帶 token 回 401 |
| 第 3 週 | 完整 OAuth + 多使用者隔離；Calendar 同步與去重 | 兩個帳號各自只看得到自己的資料；同步兩次不重複 |
| 第 4 週 | 資安測試全部跑完、修漏洞；E2E 測試 | SECURITY_TESTS.md 每一項都有結果 |
| 第 5 週 | 簡報、demo 錄影備份、彩排 | 完整彩排兩次 |

**每週的最低可 demo 版本**：第 1 週結束時就有可以展示的東西。如果後面卡住，退守方案見下節。

## 8. 風險與退守方案

| 風險 | 機率 | 退守方案 |
|---|---|---|
| OAuth 完整流程做不完 | 高 | 停在階段 A（靜態 Bearer Token、單人版），報告改講「多使用者版的設計與威脅分析」 |
| Claude 的遠端連接器與我們的 OAuth 不相容 | 中 | 改用 Claude Code（可自訂 header）或 MCP Inspector 展示 |
| `calendar.app.created` scope 行為不如預期 | 中 | 改用 `calendar.events` scope，報告說明最小權限的取捨 |
| 學校 Moodle 沒開放 web service | 低 | 全程改用自架 Moodle 展示 |
| 組員不熟 Rust | 中 | 新模組先寫清楚介面，Rust 不熟的組員負責測試腳本（可用 Python）與文件；善用 AI 輔助並一定要 code review |
| Cloud Run 費用 | 低 | `max-instances=1`、預算警示、報告後刪除服務 |
| 行事曆整合做不完 | 中 | Claude 本身有 Google Calendar 連接器，demo 改成兩個 MCP 搭配；報告重點放在驗證與隔離 |

## 9. 報告架構建議

1. 問題：AI Agent 握有學校帳號權限，搬上雲端後會發生什麼事
2. 系統展示：一句話完成「查作業 → 加行事曆」
3. 威脅模型：資產、攻擊者、信任邊界圖
4. 攻防對照：每個攻擊先示範在「沒防禦的版本」成功，再示範被擋下
5. 防禦的極限：例如使用者自己把 token 給了惡意的 AI Client、Google 帳號被盜
6. 結論與心得
