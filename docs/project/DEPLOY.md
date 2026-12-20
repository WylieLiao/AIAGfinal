# 部署：每人部署自己的一份

> 2026-12-20 改為自我部署架構。**每位組員都在自己的 Google Cloud 專案部署**，不要用別人的部署，也不要把自己的 Moodle token 交給別人。
>
> 實際的建置方式目前寫在分支 `codex/moodle-streamable-http` 的 `README.md` 與 `oauth-gateway/README.md`。結構整合（TASKS.md T01）與一鍵部署腳本（T06）完成後，這份文件會改成逐步操作說明。

## 整體流程

1. **在自己電腦取得 Moodle token**：`cargo run -- auth`。學校帳密只在這一步、只在自己電腦上使用。
2. **建立自己的 Google Cloud 專案**，綁定帳單帳戶，**設預算警示**。學生可以用 Google Cloud 的試用額度或教育抵免額。
3. **把 Moodle token 存進自己的 Secret Manager**（從標準輸入讀取，不留在指令歷史）。
4. **部署私有後端**（`moodle-mcp`）：Cloud Run 開啟 IAM 驗證，設定 `MCP_CLOUD_HOST`、`MOODLE_URL`、`MOODLE_READ_ONLY=true`，`MOODLE_TOKEN` 由 Secret Manager 注入。
5. **部署 OAuth 入口**（`oauth-gateway`）：對外公開，設定 `ISSUER`、`UPSTREAM`、`BUCKET`，`OWNER_KEY` 與 `SIGNING_KEY` 由 Secret Manager 注入。
6. **設定權限**：入口的服務帳戶只拿到「後端的 Cloud Run Invoker」「兩把入口金鑰的 Secret Accessor」「專屬儲存桶的 Storage Object User」，**不給 Moodle token 的讀取權限**。
7. **在 Claude 新增遠端 MCP**：網址填 `<入口網址>/mcp`，選 OAuth。授權頁面輸入自己的 `OWNER_KEY`。

## 常用指令

```powershell
gcloud auth login
gcloud config set project <自己的專案ID>
gcloud config set run/region asia-east1
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com storage.googleapis.com
```

建立機密（值從標準輸入讀）：

```powershell
"<值>" | gcloud secrets create MOODLE_TOKEN --data-file=-
```

## 報告結束後清理

```powershell
gcloud projects delete <自己的專案ID>
```

另外到 Moodle 撤銷 token，並到 Claude、ChatGPT 移除這個連接器。
