# 工作清單

每一項都可以直接在 GitHub 開成一個 Issue（用 `.github/ISSUE_TEMPLATE/task.yml` 範本），指派負責人，加上週次的 Milestone。完成一項就開一個 PR，PR 描述寫 `Closes #<issue 編號>`。

標籤建議：`transport`、`auth`、`calendar`、`storage`、`deploy`、`security-test`、`docs`。

## 第 1 週：本機能用 HTTP 連上

- [ ] **T01 環境建置**（全員）：安裝 Rust、clone repo、`cargo test` 全過；每人用自己的 Moodle token 跑一次 `cargo run -- whoami`
- [ ] **T02 Streamable HTTP 傳輸**（A）：新增 `serve-http` 子命令，`/mcp` 端點，監聽 `$PORT`。stdio 模式保持不變。驗收：MCP Inspector 用 HTTP 連上並呼叫 `get_schedule`
- [ ] **T03 靜態 Bearer Token 驗證**（A 或 B）：axum 中介層，constant-time 比較，沒帶或錯誤回 401。驗收：測試 A1、A2、A7
- [ ] **T04 Origin 檢查**（A）：允許清單由環境變數設定。驗收：測試 E1
- [ ] **T05 Dockerfile 完成**（A）：以 `Dockerfile` 草稿為基礎，本機 `docker run` 後可連線
- [ ] **T06 自架測試 Moodle**（D）：Docker 架好，建兩個學生帳號、兩門課、幾份作業，開啟 web service，產生兩個測試 token。寫成 `deploy/test-moodle.md`
- [ ] **T07 Google Cloud 專案**（A）：建立專案、啟用 Cloud Run／Secret Manager／Firestore／Calendar API、設預算警示，邀請組員

## 第 2 週：上雲端、OAuth 骨架

- [ ] **T08 部署到 Cloud Run**（A）：照 `DEPLOY.md`，機密走 Secret Manager。驗收：雲端網址通過 A1、A2
- [ ] **T09 Firestore 儲存層**（C）：`users/{google_sub}` 讀寫，定義 `UserStore` trait 方便測試時換成記憶體版本
- [ ] **T10 Token 加密**（C）：AES-256-GCM，associated data = google_sub，金鑰從環境變數讀。驗收：單元測試 + 測試 B4
- [ ] **T11 OAuth metadata 端點**（B）：`/.well-known/oauth-protected-resource`、`/.well-known/oauth-authorization-server`，401 時帶 `WWW-Authenticate`
- [ ] **T12 動態用戶端註冊**（B）：`/register`，驗證 `redirect_uri` 格式
- [ ] **T13 Google 登入串接**（B）：在 Google Cloud Console 建 OAuth client，`/authorize` 導去 Google，callback 取得 `sub` 和 refresh token

## 第 3 週：多使用者 + 行事曆

- [ ] **T14 發 JWT 與 `/token` 端點**（B）：authorization code + PKCE S256、refresh token 輪替。驗收：測試 A3–A6、E4–E6
- [ ] **T15 Moodle token 綁定頁**（B + C）：`/connect` 頁面，先驗 token 有效再加密儲存
- [ ] **T16 ClientResolver 多使用者改寫**（C）：`MoodleMcp` 改成每次呼叫依 user id 取 client；`site_cache`、`courses_cache` 改為以使用者區分。驗收：測試 B1、B2
- [ ] **T17 Session 綁定使用者或改 stateless**（A + C）：驗收：測試 B3
- [ ] **T18 Calendar 用戶端**（C）：建立「Moodle 作業」行事曆、insert／patch、事件 ID 計算
- [ ] **T19 `sync_deadlines_to_calendar` 工具**（C）：dry_run 預設 true、days_ahead 上限 60。驗收：同步兩次事件數不變；改截止日後重新同步會更新
- [ ] **T20 `list_synced_events` 工具**（C）
- [ ] **T21 雲端唯讀政策**（A）：部署設定加上 `MOODLE_READ_ONLY=true`、`MOODLE_DISABLE_TOOLS=download_file`。驗收：`tools/list` 不含寫入工具

## 第 4 週：資安測試與修補

- [ ] **T22 資安測試腳本**（D，全員協助）：把 `SECURITY_TESTS.md` 的 A、B、E 類寫成可重複執行的腳本（Python + requests 即可），放 `tests/security/`
- [ ] **T23 Prompt injection 測試**（D）：D1–D6，在自架 Moodle 上執行，錄影存證
- [ ] **T24 Log 與機密檢查**（D）：C1–C5，跑 gitleaks
- [ ] **T25 速率限制**（A）：驗收 E3、D6
- [ ] **T26 E2E 自然語言測試**（D）：10 句需求 × 3 次，記錄成功率
- [ ] **T27 修補找到的漏洞**（全員）

## 第 5 週：報告

- [ ] **T28 簡報**（全員，D 主筆）
- [ ] **T29 Demo 錄影備份**（D）：現場網路出問題時播放
- [ ] **T30 彩排兩次**（全員）
- [ ] **T31 報告後清理**（A）：刪除 Cloud Run 服務、撤銷 OAuth client、撤銷 Moodle 測試 token
