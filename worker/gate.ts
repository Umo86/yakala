import { createRemoteJWKSet, jwtVerify } from "jose";
import type { Config } from "./billing";
const keys = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
/**
 * The private test site is only for people invited through Cloudflare Access.
 * Returns the visitor's verified email, or null to refuse the request. Missing
 * settings refuse everyone, so the site cannot be opened by mistake.
 */
export async function visitor(env: Config, req: Request) {
  const team = env.TEAM_DOMAIN,
    token = req.headers.get("cf-access-jwt-assertion");
  if (
    !token ||
    !env.POLICY_AUD ||
    !team ||
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(team)
  )
    return null;
  if (!keys.has(team))
    keys.set(team, createRemoteJWKSet(new URL(team + "/cdn-cgi/access/certs")));
  try {
    const { payload } = await jwtVerify(token, keys.get(team)!, {
      issuer: team,
      audience: env.POLICY_AUD,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "email"],
    });
    return typeof payload.email === "string"
      ? payload.email.toLowerCase()
      : null;
  } catch {
    return null;
  }
}
