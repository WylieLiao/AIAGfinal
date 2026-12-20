# 專題規劃：Cloud Moodle MCP

> 最後更新：2026-12-20。期末報告日期確定後，請更新第 8 節的時程。
>
> **2026-12-20 架構變更**：從「一台共用伺服器服務所有人」改為「**每人部署自己的一份**」。原因見第 3 節。

## 1. 題目與目標

**題目**：讓 AI Agent 透過雲端 MCP Server 安全地操作 Moodle 與 Google Calendar

**一句話目標**：使用者對 AI 說「幫我查詢下週的 Moodle 作業，並加入 Google Calendar」，AI 透過**使用者自己部署**在 Google Cloud Run 的 MCP Server 完成，過程中沒有任何第三方（包括其他組員）能看到他的 Moodle 憑證或課業資料。

### 範圍

| 做 | 不做 |
|---|---|
| 讀取課程、作業、測驗、公告、教材、成績、行事曆（功能清單見第 5 節） | 代寫或自動繳交作業（雲端版一律 `MOODLE_READ_ONLY=true`） |
| 作業截止日同步到 Google Calendar，可重複執行不重複建立 | 測驗作答（原專案刻意不提供） |
| Streamable HTTP 遠端連線，支援 Claude 與 ChatGPT | 一台伺服器服務多位使用者 |
| 單人 OAuth 入口、私有後端、最小權限 | 收學校帳號密碼（只接受 Moodle token） |
| 一鍵部署腳本，讓每位組員部署自己的一份 | 對學校正式 Moodle 做任何攻擊測試 |

## 2. 原專案現況

以 [G36maid/moodle-mcp](https://github.com/G36maid/moodle-mcp)（MIT 授權）為基礎。可以直接沿用的部分：

- **Moodle Web Service 用戶端**：`src/client.rs`，支援 Moodle 3.7 到 5.x。
- **MCP 工具**：`src/tools/`，對應的功能見第 5 節。
- **安全開關**：`MOODLE_READ_ONLY=true` 隱藏所有寫入工具；`MOODLE_DISABLE_TOOLS` 可再關掉指定工具；萬用的 `call_ws_function` 預設關閉。
- **台科大 SSO**：`src/sso/ntust.rs`，在**自己的電腦上**用 `moodle-mcp auth` 換取 Moodle token。

## 3. 為什麼改成每人自己部署

### 問題：誰架伺服器，誰就能看到別人的憑證

最早的構想是一台伺服器服務全組。組員實際架起來後發現：其他人連線時，**伺服器管理員看得到他們的 Moodle 帳密**。這是「好奇或惡意的管理員」威脅。

### 為什麼加密解決不了

把憑證加密存在資料庫，只能防資料庫外洩。管理員握有程式碼、金鑰和執行環境，只要加一行 log，就能在憑證被解密使用的那一刻看到它。真正的解法只有兩種：

1. **讓管理員就是使用者本人**：每人部署自己的一份。
2. **讓機密不經過別人的伺服器**：在本機執行（原專案的 stdio 模式）。

業界的第三種做法是機密運算（Confidential VM 加上遠端證明，讓使用者能驗證伺服器跑的是沒被改過的程式），但超出專題範圍，報告中提及即可。

### 我們的決定

| 措施 | 防的是什麼 |
|---|---|
| **每人部署自己的一份** | 管理員看到別人的憑證（根本解決） |
| **只收 Moodle token，不收學校帳密** | 學校帳密通常是全校共用的 SSO，外洩後信箱、選課系統都會被登入；token 只能用在 Moodle，而且可以在 Moodle 個人設定隨時撤銷 |
| **token 在自己電腦上產生**（`moodle-mcp auth`），只放進自己的 Secret Manager | 帳密完全不上雲端 |
| **`MOODLE_READ_ONLY=true`** | token 就算外洩，也不能拿來繳交作業或發訊息 |

這個決定也**大幅減少工作量**：不需要多使用者隔離、資料庫加密儲存、多帳號的授權伺服器。

## 4. 系統架構

組員已在分支 `codex/moodle-streamable-http` 實作出以下架構：

```mermaid
flowchart LR
    C[AI Client<br/>Claude / ChatGPT] -- "HTTPS + OAuth access token" --> G

    subgraph P[自己的 Google Cloud 專案]
        G[OAuth 入口<br/>oauth-gateway，Node.js<br/>Cloud Run，對外公開] -- "Google ID Token<br/>（服務帳戶身分）" --> B
        B[Moodle MCP 後端<br/>moodle-mcp，Rust<br/>Cloud Run，私有，需 IAM 驗證]
        SM[Secret Manager<br/>Moodle token、入口金鑰]
        GCS[(Cloud Storage<br/>OAuth 權杖紀錄，以雜湊索引)]
        SM --> B
        SM --> G
        G <--> GCS
    end

    B -- "自己的 Moodle token" --> MD[(Moodle)]
    B -. 規劃中 .-> GC[(Google Calendar API)]
```

**兩層防護**

1. **OAuth 入口（對外）**：MCP Client 透過 OAuth 動態用戶端註冊連進來，強制 S256 PKCE。授權頁面要輸入只有擁有者知道的 `OWNER_KEY` 才會發 token。只接受 Claude 與 ChatGPT 的官方回呼網址。授權碼限用一次、有效 2 分鐘；access token 1 小時；refresh token 每次換發後重新計算 30 天有效期。
2. **MCP 後端（私有）**：Cloud Run 開啟 IAM 驗證，只有入口的服務帳戶能呼叫。後端使用無狀態 Streamable HTTP，並驗證 `Host` 與 `Origin` 標頭。就算有人知道後端網址，也無法繞過入口直接存取。

**入口不接觸 Moodle token**：Moodle token 只有後端讀得到，入口只負責驗證「是不是擁有者」。這是「職責分離」：入口被攻破時，攻擊者仍然拿不到 Moodle token 本身，只能在入口被控制期間代為查詢。

## 5. 功能清單

| 類別 | 功能 | 可以詢問的問題 | 對應的工具 |
|---|---|---|---|
| 課程 | 查詢所有課程 | 我這學期有哪些課？ | `list_courses` |
| 課程 | 查詢課程單元 | 資料結構這週教什麼？ | `get_course_overview` |
| 課程 | 課程完成進度 | 我的課程完成多少了？ | ⚠️ 原專案沒有，待確認 |
| 課程 | 活動完成進度 | 有哪些學習活動還沒完成？ | ⚠️ 原專案沒有，待確認 |
| 成績 | 查詢成績 | 我的程式設計成績是多少？ | `get_grades` |
| 作業 | 查詢作業 | 這週有哪些作業要交？ | `get_schedule`、`get_assignment` |
| 作業 | 查詢繳交狀態 | 哪些作業還沒交？ | `get_assignment`、`get_course_overview` |
| 測驗 | 查詢線上測驗 | 最近有哪些小考？ | `get_course_overview`、`get_quiz_attempts` |
| 公告 | 查詢討論區 | 這門課有哪些討論區？ | `get_course_overview` |
| 公告 | 查詢討論主題 | 老師最近發布了什麼公告？ | `get_forum_discussions` |
| 公告 | 閱讀討論內容 | 幫我整理老師的公告。 | `get_discussion_posts` |
| 教材 | 查詢檔案資源 | 老師上傳了哪些講義？ | `get_course_overview`、`fetch_file` |
| 教材 | 查詢外部連結 | 找出老師提供的學習網站。 | `get_course_overview` |
| 教材 | 查詢網頁教材 | 有哪些線上教材？ | `get_course_overview`、`fetch_file` |
| 行事曆 | 查詢近期事件 | 未來有哪些課程活動？ | `get_schedule` |
| 行事曆 | 同步到 Google Calendar | 把下週作業加到我的行事曆。 | 🔴 `sync_deadlines_to_calendar`（待開發） |

**課程完成進度、活動完成進度**在原專案的程式碼裡找不到對應工具。如果是組員自己加的版本，請把程式碼推上來；如果還沒做，可以用 Moodle 的 `core_completion_get_course_completion_status` 和 `core_completion_get_activities_completion_status` 實作（TASKS.md T12）。

## 6. 尚待開發的設計

### 6.1 Google Calendar 整合與去重

**放在哪裡**：在 Rust 後端新增工具 `sync_deadlines_to_calendar`，業務邏輯放 `src/tools/calendar_sync.rs`，`#[tool]` 方法照原專案規定寫在 `src/tools/mod.rs` 的 `#[tool_router]` 區塊。因為是單人部署，擁有者的 Google refresh token 也放在自己的 Secret Manager，由後端讀取。

**工具介面（刻意設計得很窄）**

| 參數 | 說明 |
|---|---|
| `days_ahead` | 預設 7，上限 60 |
| `course_ids` | 選填 |
| `dry_run` | 預設 `true`，只回傳預覽，不寫入 |

不提供通用的 `create_calendar_event`：如果 AI 能任意指定事件標題、時間、參加者，作業內容裡的 prompt injection 就能讓 AI 建出釣魚事件。窄介面讓事件內容只能來自 Moodle 的結構化資料。

**授權範圍（最小權限）**：優先使用 `calendar.app.created`，只能管理本應用程式自己建立的行事曆，碰不到使用者其他行事曆。第一次同步時建立「Moodle 作業」行事曆。若實作上有問題，退回 `calendar.events`。開工前請先查 Google 官方文件確認。

**去重**：Google Calendar 允許自訂事件 ID（字元 `a-v`、`0-9`，長度 5–1024）。

```text
event_id = hex( SHA-256( moodle_site + "|" + moodle_event_id ) )[0..40]
```

先 `events.insert`；回 409 代表已存在，改 `events.patch`（截止日被改時也會更新）。使用者刪掉的事件預設不復原。

**退守方案**：Claude 本身有 Google Calendar 連接器，時間不夠時可以讓 AI 同時使用我們的 MCP 和 Claude 的行事曆連接器完成 demo。

### 6.2 一鍵部署腳本

目標：組員只要有自己的 Google Cloud 專案，執行一支腳本就能部署好入口與後端。

- `deploy/deploy.ps1`（Windows）：建立服務帳戶、Secret、Cloud Storage 儲存桶、兩個 Cloud Run 服務，設定 IAM。
- 執行時才互動輸入 Moodle token，透過標準輸入寫進 Secret Manager，不留在指令歷史或檔案。
- 自動產生 `OWNER_KEY`、`SIGNING_KEY`。
- 部署完成後印出要填進 Claude 的網址。

### 6.3 專案結構整合（要先處理）

目前 GitHub 上有兩條沒有共同歷史的線：

| | `main` | `codex/moodle-streamable-http` |
|---|---|---|
| 結構 | 原專案程式碼在根目錄，保留原作者完整 commit 歷史 | 原專案程式碼複製到 `moodle-mcp/` 子資料夾，另有 `oauth-gateway/` |
| 內容 | 規劃文件 | 實際功能：Streamable HTTP、Cloud Run 容器、OAuth 入口 |

建議做法：**以 `main` 的結構為準**，把分支上的改動移植過來（Rust 改動只有 `src/main.rs`、`src/cli.rs`、`Cargo.toml` 和一個測試檔，加上整個 `oauth-gateway/` 資料夾）。好處是保留原作者歷史，之後還能用 `git merge upstream/main` 拿到原專案的安全性更新。若組員偏好子資料夾結構也可以，但要全組決定一種，見 TASKS.md T01。

## 7. 系統測試

- **功能測試**：原專案的離線測試（`wiremock` 模擬 Moodle）、分支上的 `tests/streamable_http.rs`、`oauth-gateway` 的 `npm test`。新增 Calendar 同步的模擬測試。
- **資安測試**：見 [SECURITY_TESTS.md](SECURITY_TESTS.md)。
- **AI Agent 端到端測試**：10 句自然語言需求，每句跑 3 次，記錄 AI 是否呼叫正確工具、結果是否正確，做成成功率表格。

測試用 Moodle：資安攻擊測試（例如在作業說明藏 prompt injection）一律在**自架的 Docker 版 Moodle** 進行；學校 Moodle 只用自己的帳號做唯讀展示。

## 8. 分工與時程（五週，請依實際報告日期調整）

| 角色 | 負責 |
|---|---|
| A：部署 | 結構整合、一鍵部署腳本、Cloud Run 設定 |
| B：驗證 | OAuth 入口的維護與強化（速率限制、撤銷機制） |
| C：功能 | Calendar 同步、完成進度工具 |
| D：資安測試與報告 | 自架 Moodle、攻擊測試、E2E 測試、簡報 |

| 週次 | 目標 | 完成的定義 |
|---|---|---|
| 第 1 週 | 結構整合；每人用自己的 token 在本機跑 Streamable HTTP | `main` 上有可編譯的完整程式碼，CI 通過 |
| 第 2 週 | 一鍵部署腳本；至少一位組員完成雲端部署並從 Claude 連上 | Claude 能透過入口呼叫 `get_schedule` |
| 第 3 週 | Calendar 同步；全員各自部署完成 | 同步兩次不重複；每人都有自己的服務 |
| 第 4 週 | 資安測試、修漏洞、E2E 測試 | SECURITY_TESTS.md 每項都有結果 |
| 第 5 週 | 簡報、demo 錄影備份、彩排 | 完整彩排兩次 |

## 9. 風險與退守方案

| 風險 | 退守方案 |
|---|---|
| 組員沒有 Google Cloud 帳單帳戶 | 用 Google Cloud 試用額度或教育抵免額；真的不行就用本機 stdio 模式 |
| 一鍵部署腳本做不完 | 改寫成逐步指令的文件 |
| Calendar 整合做不完 | 使用 Claude 內建的 Google Calendar 連接器 |
| `calendar.app.created` 行為不如預期 | 改用 `calendar.events`，報告說明取捨 |
| 學校 Moodle 沒開放 web service | 全程用自架 Moodle 展示 |
| Cloud Run 費用 | `max-instances=1`、預算警示、報告後刪除專案 |

## 10. 報告架構建議

1. 問題：AI Agent 握有學校帳號權限，搬上雲端後會發生什麼事
2. 系統展示：一句話完成「查作業 → 加行事曆」
3. **我們踩到的坑**：共用伺服器讓管理員看得到組員帳密 → 為什麼加密沒用 → 改成自我部署
4. 威脅模型與攻防對照
5. 防禦的極限
6. 結論與心得
