# AIAGfinal
要拚

## Moodle MCP

本專案以 [G36maid/moodle-mcp](https://github.com/G36maid/moodle-mcp/tree/57aa66d722b4eb2a56ca43acabbceca24122a9ab) 為基礎，保留 [MIT 授權](moodle-mcp/LICENSE)，新增本機 Streamable HTTP。

安裝 Rust 1.88 以上版本後，在專案根目錄執行以下指令。首次使用請依 auth 提示設定 Moodle，也可以使用 MOODLE_URL 和 MOODLE_TOKEN 環境變數。

```sh
cd moodle-mcp
cargo run --locked -- auth
cargo run --locked -- serve --transport streamable-http --port 8080
```

在同一台電腦的 MCP 客戶端選擇 Streamable HTTP，填入 `http://127.0.0.1:8080/mcp`。省略 --port 時使用 8080。啟動時不帶參數或只用 serve 仍走 stdio。

所有連線共用伺服器的 Moodle 帳號。建議先設定 MOODLE_READ_ONLY=true。端點只監聽 IPv4 本機回送位址，沒有獨立登入驗證，請勿直接轉發至公網。雲端部署需另行設定身分驗證及 HTTPS。

執行 `cargo test --locked --test streamable_http` 可在不連接 Moodle 的情況下測試握手與工具清單。

### Cloud Run 容器

在 moodle-mcp 目錄以 `docker build --platform linux/amd64 -t aiag-moodle-mcp:cloudrun .` 建置。映像不內含帳號或 Token。Cloud Run 服務需啟用 IAM 呼叫者驗證，僅授權可信任的呼叫者，所有人會共用同一組 Moodle 憑證。

| 設定 | 值 |
| --- | --- |
| MCP_CLOUD_HOST | Cloud Run 服務的完整主機名稱，結尾為 .run.app，不含 https:// 和路徑 |
| PORT | 由 Cloud Run 注入 |
| MOODLE_URL | Moodle 的 HTTPS 首頁網址 |
| MOODLE_TOKEN | 透過 Secret Manager 注入，僅授權服務帳戶存取指定密鑰 |
| MOODLE_READ_ONLY | 預設 true |

設定 MCP_CLOUD_HOST 後，容器監聽 0.0.0.0 並使用無狀態 Streamable HTTP。用戶端向 `https://<服務主機名稱>/mcp` 發出請求，並帶上以服務根網址為 audience 的 Google ID Token。一般聊天用戶端若無法提供 Google ID Token，需要另行整合授權機制。

### ChatGPT 與 Claude

使用 [OAuth 入口](oauth-gateway/README.md) 連接上述私有 Cloud Run 服務。請把入口網址加上 `/mcp` 填入平台，並使用 OAuth 動態用戶端註冊。不要將後端改為允許匿名存取。
