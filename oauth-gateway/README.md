# Moodle OAuth 入口

這是單一使用者的 OAuth 2.0 入口。所有已授權的連線都能讀取同一個 Moodle 帳戶，包括訊息、成績及課程檔案。請勿把專用授權碼分享給組員或交給 AI。

## 連線

1. 在 ChatGPT Plugins 或 Claude Connectors 新增遠端 MCP，輸入此服務的 HTTPS 根網址加上 `/mcp`。
2. 選取 OAuth 及動態用戶端註冊（DCR），不必預填 client ID 或 client secret。
3. 只在自己剛發起連線、確認網址和平台後，於此服務的 `/authorize` 頁面輸入 Secret Manager 中的 `moodle-owner-key`。這是一把可重複使用的機密金鑰。請勿使用學校密碼或 Moodle Token。
4. 返回原平台後，請它列出 Moodle 課程以確認連線。

## 部署與維護

在本目錄執行 `npm ci --ignore-scripts` 及 `npm test`。測試使用記憶體儲存與模擬後端。正式環境以本目錄 Dockerfile 建置，Cloud Run 允許外部連到入口。後端應維持私有並啟用 MOODLE_READ_ONLY。

| 環境變數 | 用途 |
| --- | --- |
| ISSUER | OAuth Cloud Run HTTPS 根網址，不含結尾斜線 |
| UPSTREAM | 私有 Moodle Cloud Run HTTPS 根網址，不含結尾斜線 |
| BUCKET | 獨立非公開 Cloud Storage 儲存桶，設定 32 天清除規則 |
| OWNER_KEY | Secret Manager 注入的隨機 32 位元組 base64url 專用授權碼 |
| SIGNING_KEY | 另一把獨立的隨機 32 位元組 base64url 簽署金鑰 |

入口服務帳戶需要後端的 Cloud Run Invoker、上述兩個密鑰的 Secret Accessor、專屬儲存桶的 Storage Object User。入口不需要讀取 Moodle Token。入口使用自己的 Google ID Token 呼叫私有後端。

僅接受指定的 ChatGPT 和 Claude 回呼網址。用戶端使用 S256 PKCE。授權碼限用一次，有效 2 分鐘。存取權杖有效 1 小時，更新權杖每次換發後有效 30 天。儲存桶中的記錄以權杖的雜湊值索引。授權範圍為 moodle.read。

若授權碼外洩，立即輪替 OWNER_KEY 和 SIGNING_KEY 並讓新版取得所有流量，停用舊版入口。只更換 OWNER_KEY 不會撤銷已發出的權杖。更換 SIGNING_KEY 後，兩個平台都需要重新註冊及授權。
