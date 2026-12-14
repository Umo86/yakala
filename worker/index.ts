import { check, market, execute } from "./store";
import { billing, webhook, type Config } from "./billing";
import { auth, identity, tidy } from "./auth";
import { visitor } from "./gate";
import { expire } from "./reservations";
import { open } from "./tools";
import { publicReviews } from "./perks";
import { deliver, remind, tidyNotices } from "./notices";
import { tellEarly } from "./offers";
import { options } from "./options";
import { boost } from "./boosts";
import { draft } from "./writer";
import { claims, giveMonths, nudge, tellMonth } from "./growth";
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
async function handle(req: Request, env: Config, guest: string | null) {
  const { origin, pathname } = new URL(req.url);
  if (req.method === "GET") {
    if (pathname.startsWith("/api/photo/"))
      return photo(env, pathname.slice(11));
    check(/^\/api\/auth\/(google|apple)/.test(pathname), 405);
    return auth(env, req, pathname.slice(10), null, guest);
  }
  check(req.method === "POST", 405);
  if (pathname === "/api/stripe/webhook") return webhook(env, req);
  // Apple sends people back with a form from its own site.
  if (pathname === "/api/auth/apple/callback")
    return auth(env, req, "apple/callback", null, guest);
  check(req.headers.get("origin") === origin, 403);
  check(
    req.headers.get("content-type")?.split(";")[0] === "application/json",
    415,
  );
  if (pathname === "/api/marketplace") return market(env.DB);
  if (pathname === "/api/options") return options(env);
  // Pictures are at most 400 KB, so anything larger is refused before reading it.
  const size = req.headers.get("content-length");
  check(size && Number(size) <= 450000, 413);
  const body = await req.json<any>().catch(() => null);
  check(body && typeof body === "object");
  if (pathname === "/api/claims") return claims(env.DB, body.id);
  if (pathname === "/api/reviews") return publicReviews(env.DB, body.shop);
  if (pathname.startsWith("/api/auth/"))
    return auth(env, req, pathname.slice(10), body, guest);
  check(pathname.startsWith("/api/private/"), 404);
  const action = pathname.slice("/api/private/".length),
    uid = await identity(env, req);
  if (!uid && action === "me") return null;
  check(uid, 401, "signed_out");
  if (action === "billing")
    return billing(env, uid, body.shop, origin, body.plan);
  if (action === "draft") return draft(env, uid, body);
  if (action === "boost") return boost(env, uid, body.target, origin);
  return execute(env, uid, action, body);
}
// Actions that can create a notice, so phones hear about it straight away.
const acts = new Set([
  "reserve",
  "cancel_reservation",
  "no_show",
  "shop_cancel",
  "collect",
  "rate",
  "report_problem",
  "admin_close_report",
  "reply_review",
  "delete_account",
  "admin_reject_appeal",
  "publish_deal",
  "post_template",
  "invite_staff",
  "review_business",
  "admin_waive_strike",
  "admin_suspend_customer",
  "admin_remove_deal",
]);
export default {
  async fetch(req: Request, env: Config, ctx?: ExecutionContext) {
    try {
      const { pathname } = new URL(req.url);
      const guest = env.TEST_SITE ? await visitor(env, req) : null;
      if (env.TEST_SITE && !guest)
        return new Response("This test site is private.", { status: 403 });
      if (env.TEST_SITE && !pathname.startsWith("/api/"))
        return env.ASSETS!.fetch(req);
      const data = await handle(req, env, guest);
      if (acts.has(pathname.slice(13))) ctx?.waitUntil(deliver(env));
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
    await open(env, now);
    await remind(env, now);
    if (new Date(now).getUTCMinutes() % 5 === 0) {
      await nudge(env, now);
      await giveMonths(env, now);
    }
    if (new Date(now).getUTCMinutes() === 0) {
      await tellMonth(env, now);
      await tellEarly(env, now);
    }
    await deliver(env);
    if (new Date(now).getUTCMinutes() === 0) {
      await tidy(env.DB, now);
      await tidyNotices(env, now);
    }
  },
};
