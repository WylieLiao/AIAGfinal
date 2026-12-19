# Cloud Moodle MCP：讓 AI Agent 安全地操作 Moodle 與 Google Calendar

資訊安全期末專題。我們以開源專案 [G36maid/moodle-mcp](https://github.com/G36maid/moodle-mcp)（MIT 授權）為基礎，把原本只能在本機用 stdio 執行的 Moodle MCP Server，擴充成**部署在 Google Cloud Run、透過 Streamable HTTP 連線、有 OAuth 身分驗證、能同步 Google Calendar** 的雲端服務。

最終展示：對 AI 說一句

> 幫我查詢下週的 Moodle 作業，並加入 Google Calendar

AI 就會透過我們的 MCP Server 自己查作業、建立行事曆事件，而且重複執行不會建出重複的事件。

## 這個專題的資安重點

把 MCP Server 搬上雲端後，原本「只有我自己的電腦能用」的前提消失了。我們要回答的問題是：

1. **別人能不能連進來**，讀到我的 Moodle 資料？（OAuth、token audience 驗證）
2. **A 使用者能不能讀到 B 的資料**？（多使用者隔離、session 綁定）
3. **Moodle token 和 Google token 外洩的風險**怎麼降到最低？（加密儲存、最小權限、不轉送 token）
4. **作業內容裡藏的 prompt injection** 能不能讓 AI 亂建行事曆或做寫入動作？（窄介面工具、雲端唯讀模式）

每一項都會用「攻擊示範 → 防禦 → 再測一次」的方式驗證，結果寫在 [資安測試計畫](docs/project/SECURITY_TESTS.md)。

## 文件導覽

| 文件 | 內容 |
|---|---|
| [docs/project/PLAN.md](docs/project/PLAN.md) | **完整規劃**：架構、七大工作項目的設計、時程、分工、風險 |
| [docs/project/TASKS.md](docs/project/TASKS.md) | 拆好的工作清單，可以直接開成 GitHub Issues |
| [docs/project/SECURITY_TESTS.md](docs/project/SECURITY_TESTS.md) | 威脅模型與資安測試案例 |
| [docs/project/DEPLOY.md](docs/project/DEPLOY.md) | Docker 與 Cloud Run 部署步驟 |
| [docs/project/DEMO.md](docs/project/DEMO.md) | 期末展示腳本 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 組員合作流程：分支、PR、commit 規則 |
| [README.upstream.md](README.upstream.md) | 原專案的 README（工具清單、本機用法） |
| [AGENTS.md](AGENTS.md) | 原專案的程式規範，改程式前必讀 |

## 目前進度

| 開發項目 | 處理方式 | 狀態 |
|---|---|---|
| Moodle API 串接 | ✅ 沿用原專案 | 完成 |
| MCP Tools（課程、作業、公告、教材、成績） | ✅ 沿用原專案 | 完成 |
| MCP 基礎架構（rmcp） | ✅ 沿用原專案 | 完成 |
| Streamable HTTP 遠端傳輸 | 🟡 擴充 | 未開始 |
| Docker 容器化 | 🟡 已附 Dockerfile 草稿 | 等 HTTP 模式完成 |
| Google Cloud Run 部署 | 🔴 新增 | 未開始 |
| OAuth 遠端身分驗證 | 🔴 新增 | 未開始 |
| 多使用者資料隔離 | 🔴 新增 | 未開始 |
| Google Calendar 整合與去重 | 🔴 新增 | 未開始 |
| 系統整合與資安測試 | 🔴 自行完成 | 未開始 |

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
