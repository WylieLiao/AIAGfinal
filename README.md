# Cloud Moodle MCP：讓 AI Agent 安全地操作 Moodle 與 Google Calendar

資訊安全期末專題。我們以開源專案 [G36maid/moodle-mcp](https://github.com/G36maid/moodle-mcp)（MIT 授權）為基礎，把原本只能在本機用 stdio 執行的 Moodle MCP Server，擴充成**部署在 Google Cloud Run、透過 Streamable HTTP 連線、有 OAuth 身分驗證、能同步 Google Calendar** 的雲端服務。

最終展示：對 AI 說一句

> 幫我查詢下週的 Moodle 作業，並加入 Google Calendar

AI 就會透過我們的 MCP Server 自己查作業、建立行事曆事件，而且重複執行不會建出重複的事件。

## 架構：每人部署自己的一份

一開始的構想是一台伺服器服務全組，但架起來後發現**伺服器管理員看得到其他組員的 Moodle 帳密**，而且加密也擋不住管理員。所以改成：

- **每人在自己的 Google Cloud 專案部署自己的一份**，管理員就是使用者本人。
- **只收 Moodle token，不收學校帳密**。token 在自己電腦上用 `moodle-mcp auth` 產生，只存進自己的 Secret Manager。
- **雲端一律唯讀**（`MOODLE_READ_ONLY=true`），token 外洩也不能繳交作業或發訊息。
- **兩層防護**：對外公開的單人 OAuth 入口，加上只有入口能呼叫的私有後端。

詳細理由與架構圖見 [PLAN.md](docs/project/PLAN.md) 第 3、4 節。

## 這個專題的資安重點

1. **管理員威脅**：為什麼加密不夠、為什麼要自我部署
2. **未授權存取**：OAuth 入口（PKCE、回呼網址白名單、權杖輪替）、私有後端（IAM）
3. **機密保護**：不收帳密、職責分離（入口讀不到 Moodle token）、最小權限
4. **Prompt injection**：作業內容裡藏的指令能不能讓 AI 做寫入動作或亂建行事曆

每一項都會用「攻擊示範 → 防禦 → 再測一次」的方式驗證，結果寫在 [資安測試計畫](docs/project/SECURITY_TESTS.md)。

## 功能

| 類別 | 可以詢問的問題 |
|---|---|
| 課程 | 我這學期有哪些課？資料結構這週教什麼？我的課程完成多少了？ |
| 成績 | 我的程式設計成績是多少？ |
| 作業 | 這週有哪些作業要交？哪些作業還沒交？ |
| 測驗 | 最近有哪些小考？ |
| 公告 | 老師最近發布了什麼公告？幫我整理老師的公告。 |
| 教材 | 老師上傳了哪些講義？找出老師提供的學習網站。 |
| 行事曆 | 未來有哪些課程活動？把下週作業加到我的行事曆（開發中） |

完整功能清單和對應的 MCP 工具見 [PLAN.md](docs/project/PLAN.md) 第 5 節。

## 文件導覽

| 文件 | 內容 |
|---|---|
| [docs/project/PLAN.md](docs/project/PLAN.md) | **完整規劃**：為什麼自我部署、架構、功能清單、待開發設計、時程、分工、風險 |
| [docs/project/TASKS.md](docs/project/TASKS.md) | 拆好的工作清單，可以直接開成 GitHub Issues |
| [docs/project/SECURITY_TESTS.md](docs/project/SECURITY_TESTS.md) | 威脅模型與資安測試案例 |
| [docs/project/DEPLOY.md](docs/project/DEPLOY.md) | 每人自己部署的流程 |
| [docs/project/DEMO.md](docs/project/DEMO.md) | 期末展示腳本 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 組員合作流程：分支、PR、commit 規則 |
| [README.upstream.md](README.upstream.md) | 原專案的 README（工具清單、本機用法） |
| [AGENTS.md](AGENTS.md) | 原專案的程式規範，改程式前必讀 |

## 目前進度

| 開發項目 | 狀態 |
|---|---|
| Moodle API 串接、MCP 工具、MCP 基礎架構 | ✅ 沿用原專案 |
| Streamable HTTP 遠端傳輸 | ✅ 完成（在分支 `codex/moodle-streamable-http`，待合併） |
| Docker 容器、私有 Cloud Run 後端 | ✅ 完成（同上） |
| 單人 OAuth 入口（支援 Claude、ChatGPT） | ✅ 完成（同上） |
| 專案結構整合進 main | 🔴 未開始（TASKS.md T01） |
| 一鍵部署腳本 | 🔴 未開始 |
| 課程／活動完成進度工具 | ⚠️ 待確認是否已有人實作 |
| Google Calendar 同步與去重 | 🔴 未開始 |
| 資安測試 | 🔴 未開始 |
| ~~多使用者資料隔離~~ | 已取消，改為每人自己部署 |

## 快速開始（開發環境）

需要：[Rust 1.88+](https://rustup.rs/)、Git、Docker Desktop（部署階段才需要）。

```bash
git clone <我們的 repo 網址>
cd <repo>
cargo build
cargo test          # 全部離線測試，不需要真的 Moodle
```

本機試用原本的 stdio 版本（需要自己的 Moodle token）：

```bash
cargo run -- auth   # 互動式登入，token 存在本機
cargo run -- whoami # 確認連線
```

> ⚠️ **絕對不要把 Moodle token、Google OAuth client secret、`.env` commit 進 repo。** `.gitignore` 已經擋掉常見檔名，但 commit 前請再看一次 `git status`。

## 授權

原始程式碼版權屬於原作者 G36maid，以 MIT 授權釋出，見 [LICENSE](LICENSE)。我們新增的部分同樣採用 MIT 授權。
