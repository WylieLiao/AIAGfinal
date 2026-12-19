use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Command, Stdio};

use serde_json::{Value, json};

struct Server(Child);

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

#[tokio::test]
async fn http_session_lists_tools() {
    let mut server = Server(
        Command::new(env!("CARGO_BIN_EXE_moodle-mcp"))
            .args(["serve", "--transport", "streamable-http", "--port", "0"])
            .env("MOODLE_URL", "https://example.invalid")
            .env("MOODLE_TOKEN", "test-token")
            .env("MOODLE_TIMEZONE", "UTC")
            .stderr(Stdio::piped())
            .spawn()
            .unwrap(),
    );
    let mut logs = BufReader::new(server.0.stderr.take().unwrap());
    let url = logs
        .by_ref()
        .lines()
        .map_while(Result::ok)
        .find_map(|line| {
            line.strip_prefix("moodle-mcp serving Streamable HTTP on ")
                .map(String::from)
        })
        .expect("server failed to start");
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .unwrap();
    let post = || {
        client
            .post(&url)
            .header("accept", "application/json, text/event-stream")
    };
    let init = json!({
        "jsonrpc":"2.0","id":1,"method":"initialize",
        "params":{"protocolVersion":"2025-06-18","capabilities":{},
                  "clientInfo":{"name":"test","version":"1"}}
    });
    let blocked = post()
        .header("origin", "https://example.invalid")
        .json(&init)
        .send()
        .await
        .unwrap();
    assert_eq!(blocked.status(), 403);
    let response = post()
        .json(&init)
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap();
    let session = response.headers()["mcp-session-id"].clone();
    assert!(response.text().await.unwrap().contains("protocolVersion"));
    let request = |body: Value| {
        post()
            .header("mcp-session-id", session.clone())
            .header("mcp-protocol-version", "2025-06-18")
            .json(&body)
    };
    let ready = request(json!({"jsonrpc":"2.0","method":"notifications/initialized"}))
        .send()
        .await
        .unwrap();
    assert_eq!(ready.status(), 202);
    let tools = request(json!({"jsonrpc":"2.0","id":2,"method":"tools/list"}))
        .send()
        .await
        .unwrap()
        .error_for_status()
        .unwrap()
        .text()
        .await
        .unwrap();
    assert!(tools.contains("get_assignment"), "{tools}");
}
