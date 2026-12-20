# 工作清單

> 2026-12-20 改為「每人自己部署」架構後重新整理。原本的多使用者隔離、資料庫加密儲存等工作已經取消，理由見 PLAN.md 第 3 節。

每一項都可以在 GitHub 開成一個 Issue（用 `.github/ISSUE_TEMPLATE/task.yml` 範本）。完成一項就開一個 PR，描述寫 `Closes #<issue 編號>`。

## 已完成（分支 `codex/moodle-streamable-http`，尚未合併進 main）

- [x] Streamable HTTP 傳輸：`moodle-mcp serve --transport streamable-http --port 8080`，不帶參數時仍走 stdio
- [x] 本機模式只監聽 127.0.0.1，並驗證 `Origin`
- [x] Cloud Run 模式：設定 `MCP_CLOUD_HOST` 後改為無狀態模式，驗證 `Host` 與 `Origin`
- [x] Cloud Run 用的 Dockerfile（以非 root 的 UID 65532 執行，預設 `MOODLE_READ_ONLY=true`）
- [x] 單人 OAuth 入口 `oauth-gateway/`：動態用戶端註冊、S256 PKCE、輪替 refresh token、回呼網址白名單
- [x] Streamable HTTP 握手測試、OAuth 入口測試

## 第 1 週：整合與本機驗證

- [ ] **T01 專案結構整合**（A，全組先決定）：把 `codex/moodle-streamable-http` 的改動移植到 `main` 的根目錄結構，見 PLAN.md 6.3。驗收：`main` 上 `cargo test` 與 `oauth-gateway` 的 `npm test` 都通過，CI 綠燈
- [ ] **T02 環境建置**（全員）：安裝 Rust、Node.js，clone repo，測試全過
- [ ] **T03 本機試用**（全員）：在自己電腦用 `cargo run -- auth` 取得自己的 Moodle token，再用 Streamable HTTP 模式讓 Claude 連上 `http://127.0.0.1:8080/mcp`
- [ ] **T04 改成只收 token**（確認誰的版本有收帳密的，負責人修改）：任何雲端元件都不能接收學校帳號密碼；帳密只在本機 `moodle-mcp auth` 時使用
- [ ] **T05 自架測試 Moodle**（D）：Docker 架好，建兩個學生帳號、兩門課、幾份作業，開啟 web service。寫成 `deploy/test-moodle.md`

## 第 2 週：一鍵部署

- [ ] **T06 部署腳本**（A）：`deploy/deploy.ps1`，見 PLAN.md 6.2。驗收：在一個全新的 Google Cloud 專案從零執行成功
- [ ] **T07 部署文件**（A）：更新 `docs/project/DEPLOY.md`，包含如何取得 Google Cloud 試用額度、如何設預算警示
- [ ] **T08 第一位組員完成雲端部署**（A）：從 Claude 透過入口呼叫 `get_schedule`
- [ ] **T09 入口速率限制**（B）：`/authorize` 的 `OWNER_KEY` 輸入加上失敗次數限制，防暴力猜測。驗收：測試 A7
- [ ] **T10 撤銷所有授權**（B）：提供一個方式讓擁有者一次撤銷所有已發出的 token（目前只能輪替 `SIGNING_KEY`）

## 第 3 週：功能

- [ ] **T11 Calendar 同步工具**（C）：`sync_deadlines_to_calendar`，見 PLAN.md 6.1。驗收：同步兩次事件數不變；截止日改了會更新
- [ ] **T12 完成進度工具**（C）：先確認「課程完成進度」「活動完成進度」是否已有人實作；沒有的話用 `core_completion_*` 系列 API 新增唯讀工具
- [ ] **T13 全員各自部署完成**（全員）

## 第 4 週：資安測試與修補

- [ ] **T14 資安測試腳本**（D，全員協助）：把 SECURITY_TESTS.md 的 A、B、E 類寫成可重複執行的腳本，放 `tests/security/`
- [ ] **T15 Prompt injection 測試**（D）：D 類，在自架 Moodle 上執行，錄影存證
- [ ] **T16 機密檢查**（D）：C 類，跑 gitleaks 掃描 git 歷史
- [ ] **T17 E2E 自然語言測試**（D）：10 句需求 × 3 次，記錄成功率
- [ ] **T18 修補找到的漏洞**（全員）

## 第 5 週：報告

- [ ] **T19 簡報**（全員，D 主筆）
- [ ] **T20 Demo 錄影備份**（D）
- [ ] **T21 彩排兩次**（全員）
- [ ] **T22 報告後清理**（全員）：各自刪除 Google Cloud 專案、撤銷 Moodle token、到 Google 帳戶移除第三方存取權

## 已取消

| 原工作 | 取消原因 |
|---|---|
| Firestore 儲存層與 token 加密 | 單人部署不需要資料庫存多人憑證，token 直接放自己的 Secret Manager |
| 多使用者 `ClientResolver` 改寫 | 每份部署只服務一個人 |
| 跨使用者 session 綁定 | 同上 |
| Google 登入作為身分來源 | 改用單人 `OWNER_KEY` 的 OAuth 入口 |
