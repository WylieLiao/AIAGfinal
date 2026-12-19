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
