import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import worker from "../worker/index";
import { setup } from "./setup.mjs";

const origin = "https://yakala.test";
let sql, env, sent;
const post = (path, body = {}, cookie = "", headers = {}) => {
  const text = JSON.stringify(body);
  return worker.fetch(
    new Request(origin + "/api/" + path, {
      method: "POST",
      body: text,
      headers: {
        origin,
        cookie,
        "content-type": "application/json",
        "content-length": String(text.length),
        ...headers,
      },
    }),
    env,
  );
};
const status = async (p) => (await p).status;
const pass = (res) => res.headers.getSetCookie().at(-1).split(";")[0];
const ask = async (email) => {
  expect(await status(post("auth/code", { email }))).toBe(200);
  return sent.at(-1).text.match(/\d{6}/)[0];
};
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  ({ sql, env } = setup());
  sent = [];
  Object.assign(env, {
    EMAIL_FROM: "hello@yakala.test",
    EMAIL: { send: async (m) => void sent.push(m) },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  sql.close();
});

test("a code signs in once and signing out ends the session", async () => {
  const code = await ask(" New@Example.com ");
  expect(sent[0].to).toBe("new@example.com");
  const res = await post("auth/verify", { email: "new@example.com", code });
  expect(res.headers.get("set-cookie")).toMatch(
    /^__Host-session=.*HttpOnly; SameSite=Lax.*Secure$/,
  );
  const cookie = pass(res);
  expect(await (await post("private/me", {}, cookie)).json()).toMatchObject({
    email: "new@example.com",
    assigned: ["customer"],
  });
  expect(
    await status(post("auth/verify", { email: "new@example.com", code })),
  ).toBe(400);
  await post("auth/logout", {}, cookie);
  expect(await (await post("private/me", {}, cookie)).json()).toBe(null);
  expect(await status(post("private/my_shops", {}, cookie))).toBe(401);
});
test("neither codes nor session tokens are stored in readable form", async () => {
  const code = await ask("a@example.com");
  const cookie = pass(
    await post("auth/verify", { email: "a@example.com", code }),
  );
  const saved = JSON.stringify([
    sql.prepare("SELECT * FROM login_codes").all(),
    sql.prepare("SELECT * FROM sessions").all(),
  ]);
  expect(saved).not.toContain('"' + code + '"');
  expect(saved).not.toContain(cookie.split("=")[1]);
});
test("guesses stop after five attempts and codes expire", async () => {
  let code = await ask("a@example.com");
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++)
    expect(
      await status(
        post("auth/verify", { email: "a@example.com", code: wrong }),
      ),
    ).toBe(400);
  expect(
    await status(post("auth/verify", { email: "a@example.com", code })),
  ).toBe(400);
  vi.setSystemTime(Date.now() + 60000);
  code = await ask("a@example.com");
  vi.setSystemTime(Date.now() + 11 * 60000);
  expect(
    await status(post("auth/verify", { email: "a@example.com", code })),
  ).toBe(400);
});
test("emails are rate limited per address", async () => {
  await ask("a@example.com");
  expect(await status(post("auth/code", { email: "a@example.com" }))).toBe(429);
  for (let i = 0; i < 4; i++) {
    vi.setSystemTime(Date.now() + 60000);
    await ask("a@example.com");
  }
  vi.setSystemTime(Date.now() + 60000);
  expect(await status(post("auth/code", { email: "a@example.com" }))).toBe(429);
  expect(sent).toHaveLength(5);
});
test("other websites and unsized requests are refused", async () => {
  expect(
    await status(post("auth/code", {}, "", { origin: "https://evil.test" })),
  ).toBe(403);
  expect(
    await status(post("auth/code", {}, "", { "content-length": "900000" })),
  ).toBe(413);
  for (const email of ["", "x", "a@b", "a@b.com,c@d.com", "a b@c.com", null])
    expect(await status(post("auth/code", { email }))).toBe(400);
});
test("Google sign-in checks state, nonce and the signed identity", async () => {
  Object.assign(env, {
    GOOGLE_CLIENT_ID: "client",
    GOOGLE_CLIENT_SECRET: "hidden",
  });
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  let claims;
  vi.stubGlobal("fetch", async (url) =>
    String(url).includes("certs")
      ? Response.json({
          keys: [{ ...(await exportJWK(publicKey)), kid: "k", alg: "RS256" }],
        })
      : Response.json({
          id_token: await new SignJWT(claims)
            .setProtectedHeader({ alg: "RS256", kid: "k" })
            .setIssuer("https://accounts.google.com")
            .setAudience("client")
            .setExpirationTime("5m")
            .sign(privateKey),
        }),
  );
  const begin = async () => {
    const res = await worker.fetch(
      new Request(origin + "/api/auth/google"),
      env,
    );
    const go = new URL(res.headers.get("location"));
    return { cookie: pass(res), query: go.searchParams };
  };
  const finish = (state, cookie) =>
    worker.fetch(
      new Request(origin + "/api/auth/google/callback?code=c&state=" + state, {
        headers: { cookie },
      }),
      env,
    );
  const { cookie, query } = await begin();
  expect(query.get("redirect_uri")).toBe(origin + "/api/auth/google/callback");
  const good = {
    email: "G@Example.com",
    email_verified: true,
    nonce: query.get("nonce"),
  };
  const failed = async (res) =>
    expect((await res).headers.get("location")).toBe(
      origin + "/?signin=failed",
    );
  claims = good;
  await failed(finish("wrong", cookie));
  await failed(finish(query.get("state"), ""));
  claims = { ...good, nonce: "other" };
  await failed(finish(query.get("state"), cookie));
  claims = { ...good, email_verified: false };
  await failed(finish(query.get("state"), cookie));
  claims = good;
  const res = await finish(query.get("state"), cookie);
  expect(res.headers.get("location")).toBe(origin + "/");
  expect((await (await post("private/me", {}, pass(res))).json()).email).toBe(
    "g@example.com",
  );
});
