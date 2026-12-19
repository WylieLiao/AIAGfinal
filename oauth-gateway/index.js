const express = require("express");
const helmet = require("helmet");
const OAuth = require("@node-oauth/oauth2-server");
const { randomBytes, createHmac, timingSafeEqual } = require("node:crypto");
const { storage, backend } = require("./storage");
const grants = ["authorization_code", "refresh_token"];
const scope = "moodle.read";
const callbacks = [
  "https://chatgpt.com/connector_platform_oauth_redirect",
  "https://claude.ai/api/mcp/auth_callback",
];
const random = () => randomBytes(32).toString("base64url");
const equal = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));
function gateway(issuer, owner, key, db, proxy) {
  if (!owner || owner.length < 40 || !key || key.length < 40)
    throw Error("Missing secrets");
  const resource = issuer + "/mcp";
  const mac = (s) => createHmac("sha256", key).update(s).digest("base64url");
  const sign = (type, data) => data + "." + mac(type + ":" + data);
  function check(type, value) {
    if (typeof value !== "string" || value.length > 2048) return false;
    const data = value.split(".")[0];
    return equal(sign(type, data), value) && data;
  }
  // Stateless registration avoids a public database write on every DCR request.
  function client(id) {
    const data = check("client", id);
    if (!data) return null;
    const [index, method] = data.split("_");
    return {
      id,
      method: methods[Number(method)],
      redirectUris: [callbacks[index]],
      grants,
    };
  }
  async function read(type, value, field) {
    if (!check(type, value)) return null;
    const record = await db.get(value);
    if (!record || record.resource !== resource || record.until <= Date.now())
      return null;
    return {
      ...record,
      [field]: new Date(record.until),
      handle: value,
      user: { id: "owner" },
    };
  }
  const server = new OAuth({
    requirePKCE: true,
    alwaysIssueNewRefreshToken: true,
    requireClientAuthentication: {
      authorization_code: false,
      refresh_token: false,
    },
    accessTokenLifetime: 3600,
    refreshTokenLifetime: 2592000,
    model: {
      getClient(id, secret) {
        const c = client(id);
        if (
          !c ||
          (c.method === "none" ? !!secret : !equal(secret, mac("secret:" + id)))
        )
          return null;
        return c;
      },
      getAuthorizationCode: (code) => read("code", code, "expiresAt"),
      revokeAuthorizationCode: (c) => db.remove(c.handle),
      getRefreshToken: (t) => read("refresh", t, "refreshTokenExpiresAt"),
      revokeToken: (t) => db.remove(t.handle),
      generateAccessToken: () => sign("access", random()),
      generateRefreshToken: () => sign("refresh", random()),
      async saveToken(t, c, user) {
        const base = { client: c, resource, scope: [scope] };
        await db.put(t.accessToken, {
          ...base,
          until: +t.accessTokenExpiresAt,
        });
        await db.put(t.refreshToken, {
          ...base,
          until: +t.refreshTokenExpiresAt,
        });
        return { ...t, client: c, user };
      },
    },
  });
  const app = express();
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          formAction: ["'self'", "https://chatgpt.com", "https://claude.ai"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );
  app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  const metadata = issuer + "/.well-known/oauth-protected-resource/mcp";
  app.get(
    [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
    ],
    (_, res) =>
      res.json({
        resource,
        authorization_servers: [issuer],
        scopes_supported: [scope],
        bearer_methods_supported: ["header"],
      }),
  );
  const methods = ["none", "client_secret_post", "client_secret_basic"];
  app.get("/.well-known/oauth-authorization-server", (_, res) =>
    res.json({
      issuer,
      authorization_endpoint: issuer + "/authorize",
      token_endpoint: issuer + "/token",
      registration_endpoint: issuer + "/register",
      authorization_response_iss_parameter_supported: true,
      response_types_supported: ["code"],
      grant_types_supported: grants,
      scopes_supported: [scope],
      token_endpoint_auth_methods_supported: methods,
      code_challenge_methods_supported: ["S256"],
    }),
  );
  const bad = (res) => res.status(400).json({ error: "invalid_request" });
  app.post("/register", express.json({ limit: "12kb" }), (req, res) => {
    const {
      redirect_uris: uris,
      token_endpoint_auth_method: method = "client_secret_basic",
    } = req.body || {};
    if (
      !Array.isArray(uris) ||
      uris.length !== 1 ||
      !callbacks.includes(uris[0])
    )
      return res.status(400).json({ error: "invalid_redirect_uri" });
    if (!methods.includes(method)) return bad(res);
    const id = sign(
      "client",
      callbacks.indexOf(uris[0]) +
        "_" +
        methods.indexOf(method) +
        "_" +
        random(),
    );
    res
      .status(201)
      .json({
        client_id: id,
        redirect_uris: uris,
        token_endpoint_auth_method: method,
        grant_types: grants,
        response_types: ["code"],
        scope,
        ...(method === "none"
          ? {}
          : {
              client_secret: mac("secret:" + id),
              client_secret_expires_at: 0,
            }),
      });
  });
  const form = express.urlencoded({
    extended: false,
    limit: "12kb",
    parameterLimit: 20,
  });
  function valid(q) {
    const c = client(q.client_id);
    return (
      c &&
      c.redirectUris[0] === q.redirect_uri &&
      q.response_type === "code" &&
      q.code_challenge_method === "S256" &&
      typeof q.code_challenge === "string" &&
      /^[A-Za-z0-9_-]{43}$/.test(q.code_challenge) &&
      (!q.scope || q.scope === scope) &&
      (q.resource === undefined || q.resource === resource) &&
      typeof q.state === "string" &&
      q.state.length > 0 &&
      q.state.length <= 1024
    );
  }
  app.get("/authorize", (req, res) => {
    if (!valid(req.query)) return bad(res);
    const nonce = random();
    res.cookie(
      "__Host-consent",
      sign("form", nonce + "_" + Date.now() + "_" + mac(req.originalUrl)),
      {
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        maxAge: 600000,
        path: "/",
      },
    );
    const name = req.query.redirect_uri === callbacks[0] ? "ChatGPT" : "Claude";
    res.type("html")
      .send(`<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Moodle 授權</title><style>body{background:#f3f7fa;color:#163452;font:17px/1.7 system-ui;margin:8vh auto;max-width:28em;padding:1em}main{background:white;padding:2em;border-radius:18px}input,button{width:100%;box-sizing:border-box;padding:1em;border:1px solid #afbcc7;border-radius:8px;margin:.6em 0}button{background:#17598a;color:white;font-size:1em}small{color:#486280}</style>
      <main><small>臺科大 Moodle · 個人連線</small><h1>授權 ${name} 唯讀存取</h1>
      <p>允許讀取你的課程、成績、訊息和檔案。無法提交作業或發送訊息。</p>
      <p>僅在你剛從自己的 ${name} 帳戶發起連線時繼續。若收到他人傳來的連結，請關閉此頁。</p>
      <form method="post"><input type="hidden" name="nonce" value="${nonce}">
      <label>專用授權碼<input type="password" name="key" required autocomplete="off"></label>
      <small>使用 Secret Manager 的 moodle-owner-key。請勿輸入學校密碼或 Moodle Token。</small>
      <button>同意並返回 ${name}</button></form></main></html>`);
  });
  app.post("/authorize", form, async (req, res) => {
    const q = req.query;
    const cookie = req.headers.cookie
      ?.split("; ")
      .find((x) => x.startsWith("__Host-consent="))
      ?.split("=")[1];
    const proof = check("form", cookie);
    const issued = Number(proof && proof.slice(44, 57));
    if (
      !valid(q) ||
      req.get("origin") !== issuer ||
      !issued ||
      Date.now() - issued > 600000 ||
      proof !== req.body?.nonce + "_" + issued + "_" + mac(req.originalUrl) ||
      !equal(req.body?.key, owner)
    )
      return res.status(403).send("授權未通過，請返回原平台重新連線。");
    res.clearCookie("__Host-consent", { secure: true, path: "/" });
    const code = sign("code", random());
    await db.put(code, {
      resource,
      until: Date.now() + 120000,
      client: client(q.client_id),
      redirectUri: q.redirect_uri,
      scope: [scope],
      codeChallenge: q.code_challenge,
      codeChallengeMethod: "S256",
    });
    const target = new URL(q.redirect_uri);
    target.search = new URLSearchParams({ code, state: q.state, iss: issuer });
    res.redirect(303, target.href);
  });
  app.post("/token", form, async (req, res) => {
    const b = req.body;
    if (
      !b ||
      !grants.includes(b.grant_type) ||
      (b.resource !== undefined && b.resource !== resource) ||
      (b.scope && b.scope !== scope) ||
      Object.values(b).some((v) => typeof v !== "string")
    )
      return bad(res);
    try {
      const out = new OAuth.Response();
      await server.token(
        new OAuth.Request({
          method: "POST",
          headers: req.headers,
          query: {},
          body: b,
        }),
        out,
      );
      res.json(out.body);
    } catch (e) {
      if (e.code >= 500) console.error("token backend error", e.name);
      res
        .status(e.code === 500 ? 500 : 400)
        .json({ error: e.code === 500 ? "server_error" : "invalid_grant" });
    }
  });
  app.all(
    "/mcp",
    async (req, res, next) => {
      if (req.get("origin") && req.get("origin") !== issuer)
        return res.sendStatus(403);
      const token = /^Bearer ([\w.-]+)$/i.exec(
        req.get("authorization") || "",
      )?.[1];
      if (!(await read("access", token, "accessTokenExpiresAt"))) {
        res.set(
          "WWW-Authenticate",
          'Bearer resource_metadata="' +
            metadata +
            '", scope="' +
            scope +
            '"' +
            (token ? ', error="invalid_token"' : ""),
        );
        return res.sendStatus(401);
      }
      next();
    },
    express.json({ limit: "1mb" }),
    proxy,
  );
  app.use((err, req, res, next) => {
    if (res.headersSent) return res.destroy();
    if (err.status === 400 || err.status === 413) return bad(res);
    console.error("gateway failure", err.name);
    res.sendStatus(502);
  });
  return app;
}
module.exports = gateway;
if (require.main === module) {
  const { ISSUER, OWNER_KEY, SIGNING_KEY, BUCKET, UPSTREAM, PORT } =
    process.env;
  gateway(
    ISSUER,
    OWNER_KEY,
    SIGNING_KEY,
    storage(BUCKET),
    backend(UPSTREAM),
  ).listen(Number(PORT || 8080));
}
