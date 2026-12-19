## 做了什麼

Closes #

## 怎麼測的

- [ ] `cargo fmt --all -- --check`
- [ ] `cargo clippy --all-targets -- -D warnings`
- [ ] `cargo test`
- [ ] 相關的資安測試（SECURITY_TESTS.md 編號）：

## 資安檢查

- [ ] 沒有把 token、金鑰、使用者資料寫進 log、錯誤訊息或 commit
- [ ] 使用者身分只從驗證過的 token 取得，不從工具參數取得
- [ ] 新增的輸入都有長度或範圍限制
