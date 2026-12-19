# 部署：Docker 與 Google Cloud Run

> 前提：`serve-http` 子命令已完成（TASKS.md T02）。在那之前映像檔可以建置，但不能提供服務。

## 1. 本機用 Docker 測試

```powershell
docker build -t moodle-mcp-cloud .
docker run --rm -p 8080:8080 --env-file .env moodle-mcp-cloud
```

另開一個終端機確認驗證有效：

```powershell
# 沒帶 token，應該回 401
curl.exe -i -X POST http://localhost:8080/mcp -H "Content-Type: application/json" -d '{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\"}'
```

用 Claude Code 連線：

```powershell
claude mcp add --transport http moodle-local http://localhost:8080/mcp --header "Authorization: Bearer <你的 MCP_API_KEY>"
```

## 2. Google Cloud 一次性設定（由一位組員做）

安裝 [gcloud CLI](https://cloud.google.com/sdk/docs/install) 後：

```powershell
gcloud auth login
gcloud projects create <專案ID> --name="moodle-mcp-final"
gcloud config set project <專案ID>
gcloud config set run/region asia-east1
```

到 Cloud Console 綁定帳單帳戶，**並在「帳單 → 預算與快訊」設一個小額預算警示**。然後啟用 API：

```powershell
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com firestore.googleapis.com calendar-json.googleapis.com
```

建立 Firestore（Native 模式）與 Cloud Run 專用的 service account：

```powershell
gcloud firestore databases create --location=asia-east1
gcloud iam service-accounts create moodle-mcp-run --display-name="moodle-mcp Cloud Run"
```

只給它需要的權限（最小權限原則）：

```powershell
gcloud projects add-iam-policy-binding <專案ID> --member="serviceAccount:moodle-mcp-run@<專案ID>.iam.gserviceaccount.com" --role="roles/datastore.user"
```

Secret Manager 的讀取權限針對個別 secret 授予（見下一節），不要給整個專案。

組員權限：到 IAM 頁面把組員加進來，開發用 `Cloud Run Developer` 就夠，不要每個人都給 Owner。

## 3. 建立機密

每個機密建一次，值從標準輸入讀，不會留在指令歷史：

```powershell
"<值>" | gcloud secrets create MCP_API_KEY --data-file=-
gcloud secrets add-iam-policy-binding MCP_API_KEY --member="serviceAccount:moodle-mcp-run@<專案ID>.iam.gserviceaccount.com" --role="roles/secretmanager.secretAccessor"
```

需要的機密：`MCP_API_KEY`、`MOODLE_TOKEN`（單人版才需要）、`GOOGLE_CLIENT_SECRET`、`TOKEN_ENCRYPTION_KEY`、`JWT_SIGNING_KEY`。

## 4. 部署

用原始碼直接部署（Cloud Build 會用 repo 裡的 Dockerfile 建置）：

```powershell
gcloud run deploy moodle-mcp --source . --service-account=moodle-mcp-run@<專案ID>.iam.gserviceaccount.com --allow-unauthenticated --min-instances=0 --max-instances=1 --set-env-vars="MOODLE_URL=https://<學校 Moodle>,MOODLE_READ_ONLY=true,MOODLE_DISABLE_TOOLS=download_file,MOODLE_TIMEZONE=Asia/Taipei" --set-secrets="MCP_API_KEY=MCP_API_KEY:latest,MOODLE_TOKEN=MOODLE_TOKEN:latest"
```

說明：

- `--allow-unauthenticated`：讓 Cloud Run 不要擋請求，因為 MCP Client 不會帶 Google 的 IAM 身分。**驗證由我們的程式負責**，所以 T03 沒完成前不要部署。
- `--max-instances=1`：避免記憶體內的 MCP session 分散在多個 instance（見 PLAN.md 4.4），同時控制費用。

部署完成會印出服務網址，之後 `MCP_PUBLIC_URL` 和 `MCP_ALLOWED_ORIGINS` 要依網址更新。

## 5. 報告結束後清理

```powershell
gcloud run services delete moodle-mcp
gcloud projects delete <專案ID>
```

另外到 Moodle 撤銷測試用的 token、到 Google 帳號的「第三方存取權」移除我們的 OAuth 應用程式。
