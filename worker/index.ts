import { check, market, execute } from "./store";
import { billing, webhook, type Config } from "./billing";
import { auth, identity, tidy } from "./auth";
import { expire } from "./reservations";
async function photo(env: Config, key: string) {
  const file = /^[0-9a-f-]{36}$/.test(key) ? await env.MEDIA.get(key) : null;
  check(file, 404);
  return new Response(file.body, {
    headers: {
      "content-type": "image/webp",
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
async function handle(req: Request, env: Config) {
  const { origin, pathname } = new URL(req.url);
  if (req.method === "GET") {
    if (pathname.startsWith("/api/photo/"))
      return photo(env, pathname.slice(11));
    check(pathname.startsWith("/api/auth/google"), 405);
    return auth(env, req, pathname.slice(10), null);
  }
  check(req.method === "POST", 405);
  if (pathname === "/api/stripe/webhook") return webhook(env, req);
  check(req.headers.get("origin") === origin, 403);
  check(
    req.headers.get("content-type")?.split(";")[0] === "application/json",
    415,
  );
  if (pathname === "/api/marketplace") return market(env.DB);
  // Pictures are at most 400 KB, so anything larger is refused before reading it.
  const size = req.headers.get("content-length");
  check(size && Number(size) <= 450000, 413);
  const body = await req.json<any>().catch(() => null);
  check(body && typeof body === "object");
  if (pathname.startsWith("/api/auth/"))
    return auth(env, req, pathname.slice(10), body);
  check(pathname.startsWith("/api/private/"), 404);
  const action = pathname.slice("/api/private/".length),
    uid = await identity(env, req);
  if (!uid && action === "me") return null;
  check(uid, 401, "signed_out");
  if (action === "billing") return billing(env, uid, body.shop, origin);
  return execute(env, uid, action, body);
}
export default {
  async fetch(req: Request, env: Config) {
    try {
      const data = await handle(req, env);
      return data instanceof Response
        ? data
        : Response.json(data, {
            headers: { "cache-control": "private, no-store" },
          });
    } catch (e) {
      if (e instanceof Response) return e;
      console.error(e);
      return Response.json({ message: "failed" }, { status: 500 });
    }
  },
  async scheduled(_: ScheduledController, env: Config) {
    const now = Date.now();
    await expire(env, now);
    if (new Date(now).getUTCMinutes() === 0) await tidy(env.DB, now);
  },
};
