# 組員合作流程

## 第一次設定

1. 安裝 [Git](https://git-scm.com/)、[Rust](https://rustup.rs/)（Windows 安裝時選預設即可，會一併要求安裝 Visual Studio C++ Build Tools）。新手可以搭配 [GitHub Desktop](https://desktop.github.com/)。
2. 接受 repo 的 Collaborator 邀請（GitHub 通知或 email）。
3. Clone 並確認可以編譯：

```bash
git clone <我們的 repo 網址>
cd <repo>
cargo test
```

4. 讀過 [AGENTS.md](AGENTS.md) 的「Rules that gate every change」，特別是：**stdio 模式下絕對不能寫 stdout**、所有 `#[tool]` 方法必須放在 `src/tools/mod.rs` 的同一個 `#[tool_router]` 區塊。

## 日常開發流程

```bash
git checkout main
git pull                              # 開工前先同步
git checkout -b feat/T02-streamable-http   # 一個工作項目一個分支，名稱帶上 TASKS.md 的編號
# ……寫程式……
cargo fmt --all
cargo clippy --all-targets -- -D warnings
cargo test
git add <改過的檔案>                   # 盡量不要用 git add .，避免誤加 .env
git commit -m "feat(transport): 新增 serve-http 子命令"
git push -u origin feat/T02-streamable-http
```

接著到 GitHub 開 Pull Request，描述寫 `Closes #<issue 編號>`，請**至少一位**組員 review 後才能 merge。

## 分支命名

| 前綴 | 用途 |
|---|---|
| `feat/` | 新功能 |
| `fix/` | 修 bug 或修漏洞 |
| `test/` | 只加測試（含資安測試腳本） |
| `docs/` | 只改文件 |

## Commit 訊息

格式：`類型(範圍): 說明`，例如：

- `feat(auth): 實作 /token 端點與 PKCE 驗證`
- `fix(store): 課程快取改為以使用者區分`
- `test(security): 新增 JWT alg none 測試`

## Review 時要看什麼

這是資安專題，review 不只看功能，也要看：

- 有沒有把 token、金鑰、使用者資料寫進 log 或錯誤訊息
- 使用者身分是不是只從驗證過的 token 取得，而不是從工具參數
- 新的輸入有沒有長度和範圍限制
- 有沒有對應的測試

## 機密處理規則

- 機密只放 `.env`（本機）或 Secret Manager（雲端），**絕對不要 commit**。
- 如果不小心 commit 了機密：**立刻撤銷該 token 或金鑰**，再處理 git 歷史。刪掉 commit 不夠，因為推上 GitHub 後任何人都可能已經拿到。
- 截圖、錄影前檢查畫面上沒有 token。

## 同步原專案的更新

原專案還在更新。需要拿新版時：

```bash
git fetch upstream
git checkout -b chore/sync-upstream
git merge upstream/main
```

`README.md` 會衝突（我們換成了專題說明，原本的在 `README.upstream.md`），保留我們的版本即可。我們刪掉了原專案的 `release.yml`（發布到 crates.io）和 `pages.yml`（部署官網），merge 時如果它們又出現，一樣刪掉。

## main 分支保護（repo 擁有者設定一次）

GitHub repo → Settings → Branches → Add branch ruleset，對 `main`：

- Require a pull request before merging（Require approvals: 1）
- Require status checks to pass（選 CI）
- Block force pushes
