import { test, expect, vi, beforeEach, afterEach } from "vitest";
import { draft, honest, ALL_DRAFTS, SHOP_DRAFTS } from "../worker/writer";
import { options } from "../worker/options";
import { setup, webp } from "./setup.mjs";

let sql, env, asked, answer;
const write = (body = {}, who = "owner") =>
  draft(env, who, {
    shop: "s",
    title: "simit",
    description: "",
    lang: "tr",
    ...body,
  });
const refused = (status, message) => async (p) => {
  const e = await p.then(
    () => null,
    (e) => e,
  );
  expect(e?.status).toBe(status);
  if (message) expect((await e.json()).message).toBe(message);
};
const reply = (made, more = {}) =>
  Response.json({
    id: "m",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: [{ type: "text", text: JSON.stringify(made) }],
    stop_reason: "end_turn",
    usage: { input_tokens: 1, output_tokens: 1 },
    ...more,
  });
const used = () => sql.prepare("SELECT count(*) n FROM drafts").get().n;
beforeEach(() => {
  ({ sql, env } = setup());
  env.ANTHROPIC_API_KEY = "test-key";
  sql.exec(
    "INSERT INTO applications(id,applicant,details,submitted) VALUES('s','owner','{}','2026-01-01T00:00:00Z');UPDATE applications SET status='approved',reviewer='admin' WHERE id='s';",
  );
  sql
    .prepare("UPDATE businesses SET status='trialing',trial_end=?")
    .run(Date.now() + 1e9);
  asked = [];
  answer = () =>
    reply({ title: "Susamlı simit", description: "Çayın yanına yakışır." });
  vi.stubGlobal("fetch", async (url, init) => {
    asked.push({
      url: String(url),
      headers: new Headers(init.headers),
      body: JSON.parse(init.body),
    });
    return answer();
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
test("a draft uses the photo and words, and sends nothing about people", async () => {
  expect(await write({ photo: webp })).toEqual({
    title: "Susamlı simit",
    description: "Çayın yanına yakışır.",
  });
  const [{ url, headers, body }] = asked;
  expect(url).toContain("https://api.anthropic.com/v1/messages");
  expect(headers.get("authorization")).toBe("Bearer test-key");
  expect(body.messages[0].content[0].source).toEqual({
    type: "base64",
    media_type: "image/webp",
    data: webp.split(",")[1],
  });
  expect(body.messages[0].content[1].text).toContain("Turkish");
  expect(JSON.stringify(body)).not.toMatch(/owner@|"shop"|"uid"/);
  expect(used()).toBe(1);
});
test("only people in a running shop can use it, and only with a key", async () => {
  await refused(403)(write({}, "other"));
  await refused(400, "draft_start")(write({ title: " " }));
  await refused(
    400,
    "bad_photo",
  )(write({ photo: "https://example.com/x.webp" }));
  await refused(400)(write({ title: "x".repeat(101) }));
  sql.exec("UPDATE businesses SET suspended=1");
  await refused(403)(write());
  expect((await options(env)).writer).toBe(true);
  delete env.ANTHROPIC_API_KEY;
  await refused(503, "not_configured")(write());
  expect((await options(env)).writer).toBe(false);
  expect(asked).toEqual([]);
});
test("safety claims the owner did not make are left out", async () => {
  answer = () =>
    reply({
      title: "Taze helal simit",
      description: "Susamlı bir halka. Gluten içermez! Vegan dostudur.",
    });
  expect(await write()).toEqual({
    title: "simit",
    description: "Susamlı bir halka.",
  });
  expect(honest("Helal tavuk. Sıcak servis edilir.", "helal tavuk")).toBe(
    "Helal tavuk. Sıcak servis edilir.",
  );
  answer = () => reply({ title: "", description: "" });
  expect(await write({ title: "", photo: webp })).toEqual({ unsure: true });
});
test("each shop and everyone together have a daily limit", async () => {
  for (let i = 0; i < SHOP_DRAFTS; i++) await write();
  await refused(429, "draft_limit")(write());
  expect(asked.length).toBe(SHOP_DRAFTS);
  sql.prepare("UPDATE drafts SET created=?").run(Date.now() - 86400001);
  await write();
  // Other shops share the overall limit.
  sql.exec(
    "INSERT INTO applications(id,applicant,details,submitted) VALUES('t','other','{}','2026-01-01T00:00:00Z');UPDATE applications SET status='approved',reviewer='admin' WHERE id='t';",
  );
  for (let i = 1; i < ALL_DRAFTS; i++)
    sql.prepare("INSERT INTO drafts VALUES(?,'t',?)").run("d" + i, Date.now());
  await refused(429, "draft_limit")(write());
});
test("a failed try is explained and not counted", async () => {
  for (const bad of [
    () =>
      Response.json(
        {
          type: "error",
          error: { type: "authentication_error", message: "x" },
        },
        { status: 401 },
      ),
    () => reply({}, { stop_reason: "refusal", content: [] }),
    () => reply({}, { stop_reason: "max_tokens" }),
    () => reply({}, { content: [{ type: "text", text: "not json" }] }),
  ]) {
    answer = bad;
    await refused(502, "draft_failed")(write());
  }
  expect(used()).toBe(0);
  expect(JSON.stringify(console.error.mock.calls)).not.toContain("test-key");
});
