FROM rust:1-trixie AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY src ./src
COPY skills/moodle/SKILL.md ./skills/moodle/SKILL.md
RUN CARGO_PROFILE_RELEASE_LTO=false cargo build --release --locked --bin moodle-mcp

FROM debian:trixie-slim
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=build /app/target/release/moodle-mcp /usr/local/bin/
USER 65532:65532
ENV MOODLE_READ_ONLY=true
ENTRYPOINT ["moodle-mcp", "serve", "--transport", "streamable-http"]
