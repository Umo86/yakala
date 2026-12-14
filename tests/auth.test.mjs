import { test, expect, vi, beforeEach, afterEach } from "vitest";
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
test("an account exists only after the emailed code comes back", async () => {
  const people = () =>
    sql
      .prepare("SELECT count(*) n FROM profiles WHERE email='new@example.com'")
      .get().n;
  const code = await ask("new@example.com");
  expect(sent.at(-1).to).toBe("new@example.com");
  expect(people()).toBe(0);
  const wrong = String((Number(code) + 1) % 1e6).padStart(6, "0");
  expect(
    await status(
      post("auth/verify", { email: "new@example.com", code: wrong }),
    ),
  ).toBe(400);
  // A code proves only the address it was sent to.
  expect(
    await status(post("auth/verify", { email: "else@example.com", code })),
  ).toBe(400);
  expect(people()).toBe(0);
  expect(
    await status(post("auth/verify", { email: "new@example.com", code })),
  ).toBe(200);
  expect(people()).toBe(1);
});
test("email is the only way in", async () => {
  for (const way of ["google", "apple", "google/callback", "apple/callback"]) {
    expect(
      await status(worker.fetch(new Request(origin + "/api/auth/" + way), env)),
    ).toBe(405);
    expect(await status(post("auth/" + way))).toBe(404);
  }
});
