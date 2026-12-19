# 草稿：`serve-http` 子命令完成前（TASKS.md T02），這個映像檔只能建置，不能提供 HTTP 服務。

FROM rust:1-bookworm AS builder
WORKDIR /app
# 先只複製 manifest，讓依賴套件的編譯結果可以被 Docker 快取。
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo "fn main() {}" > src/main.rs && echo "" > src/lib.rs \
    && cargo build --release --locked || true
COPY src ./src
RUN touch src/main.rs src/lib.rs && cargo build --release --locked

# distroless：沒有 shell、沒有套件管理器，攻擊面最小；nonroot 以 UID 65532 執行。
FROM gcr.io/distroless/cc-debian12:nonroot
COPY --from=builder /app/target/release/moodle-mcp /usr/local/bin/moodle-mcp
ENV PORT=8080 \
    MOODLE_READ_ONLY=true \
    MOODLE_DISABLE_TOOLS=download_file \
    MOODLE_ENABLE_WS_FUNCTION=false \
    MOODLE_TIMEZONE=Asia/Taipei
EXPOSE 8080
USER nonroot
ENTRYPOINT ["/usr/local/bin/moodle-mcp"]
CMD ["serve-http"]
