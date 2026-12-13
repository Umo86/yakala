import { createRemoteJWKSet, jwtVerify } from "jose";
import { check, market, execute } from "./store";
import { billing, webhook, type Config } from "./billing";
const keys = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
async function handle(req: Request, env: Config) {
  const { origin, pathname } = new URL(req.url);
  const login = pathname === "/api/private/login" && req.method === "GET";
  check(req.method === "POST" || login, 405);
  if (pathname === "/api/stripe/webhook") return webhook(env, req);
  if (!login) {
    check(req.headers.get("origin") === origin, 403);
    check(
      req.headers.get("content-type")?.split(";")[0] === "application/json",
      415,
    );
  }
  if (pathname === "/api/marketplace") return market(env.DB);
  check(pathname.startsWith("/api/private/"), 404);
  const token = req.headers.get("Cf-Access-Jwt-Assertion");
  check(token && env.ACCESS_TEAM && env.ACCESS_AUD, 401);
  const issuer = "https://" + env.ACCESS_TEAM + ".cloudflareaccess.com";
  if (!keys.has(issuer))
    keys.set(
      issuer,
      createRemoteJWKSet(new URL(issuer + "/cdn-cgi/access/certs")),
    );
  const verified = await jwtVerify(token, keys.get(issuer)!, {
    issuer,
    audience: env.ACCESS_AUD,
    algorithms: ["RS256"],
    requiredClaims: ["exp", "sub", "email"],
  }).catch(() => null);
  check(
    verified?.payload.sub && typeof verified.payload.email === "string",
    401,
  );
  const { sub, email } = verified.payload;
  if (login) {
    await env.DB.prepare(
      "INSERT INTO profiles(id,email) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email",
    )
      .bind(sub, email)
      .run();
    return Response.redirect(origin + "/", 303);
  }
  const action = pathname.slice("/api/private/".length);
  check(Number(req.headers.get("content-length")) <= 450000, 413);
  const body = await req.json<any>().catch(() => null);
  check(body && typeof body === "object");
  if (action === "billing") return billing(env, sub, body.shop, origin);
  return execute(env.DB, sub, action, body);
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
      return e instanceof Response
        ? e
        : Response.json({ message: "failed" }, { status: 500 });
    }
  },
};
