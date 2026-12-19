//! moodle-mcp binary — one core (`src/tools/*`), two thin frontends:
//!
//! - `moodle-mcp` / `moodle-mcp serve` → MCP stdio server (what MCP
//!   clients launch)
//! - `moodle-mcp auth` → obtain/store/inspect the credential
//! - `moodle-mcp <tool>` → the same tools as CLI subcommands (JSON output)
//!
//! Credentials resolve env-first: `MOODLE_URL`/`MOODLE_TOKEN` when both are
//! set, else the credential file `moodle-mcp auth` wrote.

use std::sync::Arc;

use clap::Parser;
use moodle_mcp::cli::{Cli, Command, Transport};
use moodle_mcp::client::MoodleClient;
use moodle_mcp::config::Config;
use moodle_mcp::tools::MoodleMcp;
use rmcp::{ServiceExt, transport::stdio};

async fn serve(http_port: Option<u16>) -> Result<(), Box<dyn std::error::Error>> {
    moodle_mcp::logging::init();
    let cfg = match Config::load() {
        Ok(cfg) => cfg,
        Err(e) => {
            eprintln!("moodle-mcp: configuration error: {e}");
            eprintln!(
                "run `moodle-mcp auth` once to store a credential — client configs need no \
                 env vars after that"
            );
            std::process::exit(2);
        }
    };
    tracing::info!(
        "starting moodle-mcp v{} for {}",
        env!("CARGO_PKG_VERSION"),
        cfg.base_url
    );

    let client = Arc::new(MoodleClient::new(cfg.clone())?);
    // The timezone probe costs a full round-trip on a slow site, and MCP
    // clients treat a late `initialize` reply as a dead server — resolve
    // it while serving instead of before the handshake. Timestamps render
    // in UTC until it lands (set_timezone's first call wins).
    let tz_client = Arc::clone(&client);
    let (tz_opt, timeout) = (cfg.timezone.clone(), cfg.timeout_secs);
    tokio::spawn(async move {
        moodle_mcp::session::resolve_timezone(&tz_client, tz_opt.as_deref(), timeout).await;
    });
    if cfg.read_only {
        tracing::info!("read-only mode: write, upload and raw-call tools are disabled");
    }
    if !cfg.enable_ws_function {
        tracing::info!(
            "web-service escape hatch (list_ws_functions, call_ws_function) is off — set MOODLE_ENABLE_WS_FUNCTION=true to enable it"
        );
    }
    let server = MoodleMcp::new_with_policy(
        client,
        cfg.read_only,
        cfg.enable_ws_function,
        cfg.disabled_tools.clone(),
    );

    if let Some(port) = http_port {
        use rmcp::transport::streamable_http_server::{
            StreamableHttpServerConfig, StreamableHttpService, session::local::LocalSessionManager,
        };

        use std::net::Ipv4Addr;

        let cloud_host = std::env::var("MCP_CLOUD_HOST").ok();
        let (ip, port) = if let Some(host) = &cloud_host {
            if !host.ends_with(".run.app")
                || !host
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'.' || c == b'-')
            {
                return Err("MCP_CLOUD_HOST must be a Cloud Run hostname".into());
            }
            (
                Ipv4Addr::UNSPECIFIED,
                std::env::var("PORT")?.parse::<u16>()?,
            )
        } else {
            (Ipv4Addr::LOCALHOST, port)
        };
        let listener = tokio::net::TcpListener::bind((ip, port)).await?;
        let addr = listener.local_addr()?;
        let mut config = StreamableHttpServerConfig::default();
        if let Some(host) = cloud_host {
            // Requests can reach different instances or follow a cold start.
            config.legacy_session_mode = false;
            config = config
                .with_allowed_origins([format!("https://{host}")])
                .with_allowed_hosts([host]);
        } else {
            config = config.with_allowed_origins([
                format!("http://{addr}"),
                format!("http://localhost:{}", addr.port()),
            ]);
        }
        let service = StreamableHttpService::new(
            move || Ok(server.clone()),
            Arc::new(LocalSessionManager::default()),
            config,
        );
        let app = axum::Router::new().route_service("/mcp", service);
        eprintln!("moodle-mcp serving Streamable HTTP on http://{addr}/mcp");
        axum::serve(listener, app).await?;
        return Ok(());
    }

    let running = server.serve(stdio()).await?;
    tracing::info!("moodle-mcp serving on stdio");
    running.waiting().await?;
    tracing::info!("client disconnected, shutting down");
    Ok(())
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let cli = Cli::parse();
    match cli.command {
        // Bare `moodle-mcp` is the stdio server: every existing client
        // config invokes exactly this, so the default must never change.
        None => serve(None).await,
        Some(Command::Serve { transport, port }) => match transport {
            Transport::Stdio => serve(None).await,
            Transport::StreamableHttp => serve(Some(port)).await,
        },
        Some(cmd) => moodle_mcp::cli::run(cmd).await,
    }
}
