# 資安測試腳本

放 SECURITY_TESTS.md 裡 A、B、E 類測試的自動化腳本（TASKS.md T22）。

- 用 Python + `requests` 即可，不需要會 Rust。
- 服務網址和 token 從環境變數讀（`MCP_URL`、`MCP_TOKEN_USER_A`、`MCP_TOKEN_USER_B`），不要寫死在程式裡。
- 輸出放 `tests/security/output/`（已被 .gitignore 排除，因為可能含 token）。
- 只能對我們自己的服務執行。
