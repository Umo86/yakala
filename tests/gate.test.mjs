import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import worker from "../worker/index";
import { setup } from "./setup.mjs";

const origin = "https://yakala-test.example.workers.dev",
  aud = "a".repeat(64);
let sql,
  env,
  privateKey,
  teams = 0;
const pass = (more = {}, key = privateKey) =>
  new SignJWT({ email: "Tester@Example.com", ...more.claims })
    .setProtectedHeader({ alg: "RS256", kid: "k" })
    .setIssuer(more.issuer ?? env.TEAM_DOMAIN)
    .setAudience(more.aud ?? aud)
    .setExpirationTime(more.exp ?? "1h")
    .sign(key);
const open = (path, token, init = {}) =>
  worker.fetch(
    new Request(origin + path, {
      ...init,
      headers: {
        ...init.headers,
        ...(token && { "cf-access-jwt-assertion": token }),
      },
    }),
    env,
  );
const code = (token, email) => {
  const body = JSON.stringify({ email });
  return open("/api/auth/code", token, {
    method: "POST",
    body,
    headers: {
      origin,
      "content-type": "application/json",
      "content-length": String(body.length),
    },
  });
};
beforeEach(async () => {
  ({ sql, env } = setup());
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k", alg: "RS256" };
  vi.stubGlobal("fetch", async () => Response.json({ keys: [jwk] }));
  Object.assign(env, {
    TEST_SITE: "1",
    TEAM_DOMAIN: `https://team${++teams}.cloudflareaccess.com`,
    POLICY_AUD: aud,
    ASSETS: { fetch: async () => new Response("page") },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  sql.close();
});

test("invited people get in, to pages and data", async () => {
  expect(await (await open("/", await pass())).text()).toBe("page");
  expect((await code(await pass(), "owner@yakala.test")).status).toBe(200);
});
test("everyone else is refused, for pages and data", async () => {
  const other = (await generateKeyPair("RS256")).privateKey;
  for (const token of [
    null,
    "nonsense",
    await pass({}, other),
    await pass({ aud: "b".repeat(64) }),
    await pass({ issuer: "https://evil.cloudflareaccess.com" }),
    await pass({ exp: 1 }),
    await pass({ claims: { email: undefined } }),
  ]) {
    expect((await open("/", token)).status).toBe(403);
    expect((await code(token, "admin@yakala.test")).status).toBe(403);
  }
});
test("an unfinished setup lets nobody in", async () => {
  const token = await pass();
  for (const k of ["TEAM_DOMAIN", "POLICY_AUD"]) {
    const { [k]: kept } = env;
    for (const empty of ["", undefined]) {
      env[k] = empty;
      expect((await open("/", token)).status).toBe(403);
    }
    env[k] = kept;
  }
});
test("codes are shown for sample people and your own address only", async () => {
  for (const email of ["admin@yakala.test", "tester@example.com"])
    expect((await (await code(await pass(), email)).json()).code).toMatch(
      /^\d{6}$/,
    );
  for (const email of ["someone@example.com", "a@evil-yakala.test"])
    expect((await code(await pass(), email)).status).toBe(403);
});
test("the normal site never shows a code", async () => {
  const token = await pass();
  delete env.TEST_SITE;
  expect((await code(token, "admin@yakala.test")).status).toBe(503);
  Object.assign(env, {
    EMAIL_FROM: "x@y.test",
    EMAIL: { send: async () => {} },
  });
  expect(await (await code(token, "admin@yakala.test")).json()).toBe(true);
});
