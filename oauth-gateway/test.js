const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes, createHash } = require("node:crypto");
const gateway = require("./index");
const issuer = "https://gateway.example";
const owner = randomBytes(32).toString("hex");
const db = new Map();
const server = gateway(
  issuer,
  owner,
  owner,
  {
    put: (k, v) => db.set(k, v),
    get: (k) => db.get(k),
    remove: (k) => db.delete(k),
  },
  (_, res) => res.sendStatus(200),
).listen(0, "127.0.0.1");
test.after(() => server.close());
test("OAuth with PKCE", async () => {
  const url = "http://127.0.0.1:" + server.address().port;
  const post = (path, data, headers = {}) =>
    fetch(url + path, {
      method: "POST",
      redirect: "manual",
      headers,
      body: new URLSearchParams(data),
    });
  const register = (uri, method) =>
    fetch(url + "/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        redirect_uris: [uri],
        token_endpoint_auth_method: method,
      }),
    });
  assert.equal((await fetch(url + "/mcp")).status, 401);
  assert.equal((await register("https://example.com", "none")).status, 400);
  for (const [uri, method] of [
    ["https://chatgpt.com/connector_platform_oauth_redirect", "none"],
    ["https://claude.ai/api/mcp/auth_callback", "client_secret_post"],
    ["https://claude.ai/api/mcp/auth_callback", "client_secret_basic"],
  ]) {
    const { client_id, client_secret } = await (
      await register(uri, method)
    ).json();
    const creds =
      method === "client_secret_post"
        ? { client_id, client_secret }
        : { client_id };
    const headers =
      method === "client_secret_basic"
        ? {
            authorization:
              "Basic " +
              Buffer.from(client_id + ":" + client_secret).toString("base64"),
          }
        : {};
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const path =
      "/authorize?" +
      new URLSearchParams({
        client_id,
        redirect_uri: uri,
        response_type: "code",
        state: "test",
        code_challenge: challenge,
        code_challenge_method: "S256",
        resource: issuer + "/mcp",
      });
    async function authorize() {
      const page = await fetch(url + path);
      assert.equal(page.status, 200);
      const nonce = (await page.text()).match(
        /name="nonce" value="([^"]+)"/,
      )[1];
      const h = {
        cookie: page.headers.get("set-cookie").split(";")[0],
        origin: issuer,
      };
      assert.equal((await post(path, { nonce, key: "bad" }, h)).status, 403);
      const response = await post(path, { nonce, key: owner }, h);
      assert.equal(response.status, 303);
      const target = new URL(response.headers.get("location"));
      assert.equal(target.searchParams.get("iss"), issuer);
      return target.searchParams.get("code");
    }
    const data = {
      ...creds,
      redirect_uri: uri,
      grant_type: "authorization_code",
      code_verifier: verifier,
      code: await authorize(),
    };
    assert.equal(
      (
        await post(
          "/token",
          { ...data, code_verifier: "X".repeat(43) },
          headers,
        )
      ).status,
      400,
    );
    data.code = await authorize();
    const token = await post("/token", data, headers);
    assert.equal(token.status, 200);
    const t = await token.json();
    assert.equal((await post("/token", data, headers)).status, 400);
    assert.equal(
      (
        await fetch(url + "/mcp", {
          headers: { authorization: "Bearer " + t.access_token },
        })
      ).status,
      200,
    );
    const refresh = {
      ...creds,
      grant_type: "refresh_token",
      refresh_token: t.refresh_token,
    };
    assert.equal((await post("/token", refresh, headers)).status, 200);
    assert.equal((await post("/token", refresh, headers)).status, 400);
  }
});
