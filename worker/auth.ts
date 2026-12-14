import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from "jose";
import type { Config } from "./billing";
import { check } from "./store";
import { digest, pick, random, same, sign } from "./secure";
import { bar } from "./perks";
const MINUTE = 60000,
  SESSION = 60 * 86400000,
  CODE_LIFE = 10 * MINUTE;

const cookies = (req: Request) =>
  new Map(
    (req.headers.get("cookie") || "").split(/; */).map((c) => {
      const i = c.indexOf("=");
      return [c.slice(0, i), c.slice(i + 1)] as const;
    }),
  );
const secure = (req: Request) => new URL(req.url).protocol === "https:";
// The __Host- prefix needs HTTPS, so plain names are used on local http.
const named = (req: Request, name: string) =>
  (secure(req) ? "__Host-" : "") + name;
const cookie = (
  req: Request,
  name: string,
  value: string,
  seconds: number,
  site = "Lax",
) =>
  named(req, name) +
  "=" +
  value +
  "; Path=/; HttpOnly; SameSite=" +
  site +
  "; Max-Age=" +
  seconds +
  (secure(req) ? "; Secure" : "");

export async function identity(env: Config, req: Request) {
  const token = cookies(req).get(named(req, "session"));
  if (!token) return null;
  const row = await env.DB.prepare(
    "SELECT s.profile FROM sessions s JOIN profiles p ON p.id=s.profile WHERE s.hash=? AND s.expires>? AND p.suspended=0",
  )
    .bind(await digest(token), Date.now())
    .first<{ profile: string }>();
  return row?.profile ?? null;
}
async function start(env: Config, req: Request, email: string) {
  await env.DB.prepare(
    "INSERT INTO profiles(id,email,created,banned_until) VALUES(?,?,?,coalesce((SELECT until FROM bars WHERE hash=?),0)) ON CONFLICT(email) DO NOTHING",
  )
    .bind(crypto.randomUUID(), email, Date.now(), await bar(env, email))
    .run();
  const person = await env.DB.prepare(
    "SELECT suspended FROM profiles WHERE email=?",
  )
    .bind(email)
    .first<{ suspended: number }>();
  check(!person!.suspended, 403, "suspended");
  const token = random(32);
  await env.DB.prepare(
    "INSERT INTO sessions(hash,profile,expires) SELECT ?,id,? FROM profiles WHERE email=?",
  )
    .bind(await digest(token), Date.now() + SESSION, email)
    .run();
  return cookie(req, "session", token, SESSION / 1000);
}

const letter = {
  en: {
    subject: (c: string) => c + " is your Yakala sign-in code",
    text: (c: string) =>
      `Your Yakala sign-in code is ${c}. It works for 10 minutes. If you did not ask for it, ignore this email.`,
  },
  tr: {
    subject: (c: string) => "Yakala giriş kodunuz: " + c,
    text: (c: string) =>
      `Yakala giriş kodunuz ${c}. Kod 10 dakika geçerlidir. Bu kodu siz istemediyseniz bu e-postayı dikkate almayın.`,
  },
};
function address(value: unknown) {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  check(
    email.length <= 254 &&
      /^[^\s@<>"(),;:\\]+@[^\s@<>"(),;:\\]+\.[a-z0-9-]{2,}$/.test(email),
    400,
    "bad_email",
  );
  return email;
}
async function sendCode(
  env: Config,
  req: Request,
  body: any,
  guest: string | null,
) {
  const email = address(body.email),
    now = Date.now(),
    ip = req.headers.get("cf-connecting-ip") || "local",
    code = pick("0123456789", 6),
    id = crypto.randomUUID(),
    local = ["localhost", "127.0.0.1"].includes(new URL(req.url).hostname);
  // Invited testers can use their own address or the sample people. They see the
  // code on screen, because the test site cannot send email.
  const shown =
    !!env.TEST_SITE &&
    !!guest &&
    (email === guest || email.endsWith("@yakala.test"));
  check(!env.TEST_SITE || shown, 403, "test_only");
  check(local || shown || (env.EMAIL && env.EMAIL_FROM), 503, "not_configured");
  const saved = await env.DB.prepare(
    `INSERT INTO login_codes(id,email,ip,hash,created) SELECT ?,?,?,?,?
     WHERE NOT EXISTS (SELECT 1 FROM login_codes WHERE email=? AND created>?)
     AND (SELECT count(*) FROM login_codes WHERE email=? AND created>?)<5
     AND (SELECT count(*) FROM login_codes WHERE ip=? AND created>?)<30`,
  )
    .bind(
      id,
      email,
      ip,
      await sign(env.APP_SECRET, "code:" + id + ":" + code),
      now,
      email,
      now - 45000,
      email,
      now - 60 * MINUTE,
      ip,
      now - 60 * MINUTE,
    )
    .run();
  check(saved.meta.changes, 429, "slow_down");
  if (shown) return { code };
  // Only a request to this computer can have a local hostname.
  if (local) {
    console.log("Local sign-in code for " + email + ": " + code);
    return true;
  }
  const words = letter[body.lang === "tr" ? "tr" : "en"];
  await env.EMAIL!.send({
    to: email,
    from: { email: env.EMAIL_FROM!, name: "Yakala" },
    subject: words.subject(code),
    text: words.text(code),
  });
  return true;
}
async function verifyCode(env: Config, req: Request, body: any) {
  const email = address(body.email),
    code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
  check(/^\d{6}$/.test(code), 400, "bad_code");
  // Counting the attempt first means parallel guesses cannot exceed the limit.
  const row = await env.DB.prepare(
    `UPDATE login_codes SET attempts=attempts+1 WHERE id=(
      SELECT id FROM login_codes WHERE email=? ORDER BY created DESC LIMIT 1)
     AND used=0 AND attempts<5 AND created>? RETURNING id,hash`,
  )
    .bind(email, Date.now() - CODE_LIFE)
    .first<{ id: string; hash: string }>();
  check(row, 400, "bad_code");
  check(
    same(row.hash, await sign(env.APP_SECRET, "code:" + row.id + ":" + code)),
    400,
    "bad_code",
  );
  const spent = await env.DB.prepare(
    "UPDATE login_codes SET used=1 WHERE id=? AND used=0",
  )
    .bind(row.id)
    .run();
  check(spent.meta.changes, 400, "bad_code");
  return Response.json(true, {
    headers: { "set-cookie": await start(env, req, email) },
  });
}

/** The other ways to sign in that have their keys. */
export const providers = (env: Config) => [
  ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? ["google"] : []),
  ...(env.APPLE_CLIENT_ID &&
  env.APPLE_TEAM_ID &&
  env.APPLE_KEY_ID &&
  env.APPLE_PRIVATE_KEY
    ? ["apple"]
    : []),
];
const googleKeys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);
async function google(env: Config, req: Request, callback: boolean) {
  check(
    env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET,
    503,
    "not_configured",
  );
  const url = new URL(req.url),
    redirect = url.origin + "/api/auth/google/callback";
  if (!callback) {
    const state = random(24);
    const go = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    go.search = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: redirect,
      response_type: "code",
      scope: "openid email",
      state: await digest("state:" + state),
      nonce: await digest("nonce:" + state),
      prompt: "select_account",
    }).toString();
    return new Response(null, {
      status: 302,
      headers: {
        location: go.toString(),
        "set-cookie": cookie(req, "oauth", state, 600),
      },
    });
  }
  const headers = new Headers({ location: url.origin + "/?signin=failed" });
  headers.append("set-cookie", cookie(req, "oauth", "", 0));
  try {
    const state = cookies(req).get(named(req, "oauth"));
    check(
      state &&
        same(
          url.searchParams.get("state") || "",
          await digest("state:" + state),
        ),
    );
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        code: url.searchParams.get("code") || "",
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirect,
        grant_type: "authorization_code",
      }),
    });
    check(res.ok);
    const { id_token } = (await res.json()) as { id_token: string };
    const { payload } = await jwtVerify(id_token, googleKeys, {
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      audience: env.GOOGLE_CLIENT_ID,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "email"],
    });
    check(
      payload.email_verified === true &&
        payload.nonce === (await digest("nonce:" + state)),
    );
    headers.append("set-cookie", await start(env, req, address(payload.email)));
    headers.set("location", url.origin + "/");
  } catch (e) {
    if (!(e instanceof Response)) console.error("Google sign-in failed", e);
  }
  return new Response(null, { status: 302, headers });
}
const appleKeys = createRemoteJWKSet(
  new URL("https://appleid.apple.com/auth/keys"),
);
async function apple(env: Config, req: Request, callback: boolean) {
  // Apple only works over HTTPS. It returns with a form from its own site, and the
  // browser sends a cookie along with that only when it is marked SameSite=None.
  check(providers(env).includes("apple") && secure(req), 503, "not_configured");
  const url = new URL(req.url),
    id = env.APPLE_CLIENT_ID!,
    redirect = url.origin + "/api/auth/apple/callback";
  if (!callback) {
    const state = random(24);
    const go = new URL("https://appleid.apple.com/auth/authorize");
    go.search = new URLSearchParams({
      client_id: id,
      redirect_uri: redirect,
      response_type: "code",
      response_mode: "form_post",
      scope: "email",
      state: await digest("state:" + state),
      nonce: await digest("nonce:" + state),
    }).toString();
    return new Response(null, {
      status: 302,
      headers: {
        location: go.toString(),
        "set-cookie": cookie(req, "apple", state, 600, "None"),
      },
    });
  }
  const headers = new Headers({ location: url.origin + "/?signin=failed" });
  headers.append("set-cookie", cookie(req, "apple", "", 0, "None"));
  try {
    const state = cookies(req).get(named(req, "apple")),
      size = Number(req.headers.get("content-length") || NaN);
    check(size <= 20000, 413);
    const form = new URLSearchParams(await req.text());
    check(
      state &&
        same(form.get("state") || "", await digest("state:" + state)) &&
        form.get("code"),
    );
    const secret = await new SignJWT()
      .setProtectedHeader({ alg: "ES256", kid: env.APPLE_KEY_ID! })
      .setIssuer(env.APPLE_TEAM_ID!)
      .setSubject(id)
      .setAudience("https://appleid.apple.com")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(
        await importPKCS8(
          env.APPLE_PRIVATE_KEY!.replaceAll("\\n", "\n"),
          "ES256",
        ),
      );
    const res = await fetch("https://appleid.apple.com/auth/token", {
      method: "POST",
      body: new URLSearchParams({
        code: form.get("code")!,
        client_id: id,
        client_secret: secret,
        redirect_uri: redirect,
        grant_type: "authorization_code",
      }),
    });
    check(res.ok);
    const { id_token } = (await res.json()) as { id_token: string };
    const { payload } = await jwtVerify(id_token, appleKeys, {
      issuer: "https://appleid.apple.com",
      audience: id,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "email"],
    });
    // Apple sends this as a word in some answers.
    check(
      [true, "true"].includes(payload.email_verified as string | boolean) &&
        payload.nonce === (await digest("nonce:" + state)),
    );
    headers.append("set-cookie", await start(env, req, address(payload.email)));
    headers.set("location", url.origin + "/");
  } catch (e) {
    if (!(e instanceof Response)) console.error("Apple sign-in failed", e);
  }
  return new Response(null, { status: 303, headers });
}
export async function auth(
  env: Config,
  req: Request,
  action: string,
  body: any,
  guest: string | null,
) {
  switch (req.method + " " + action) {
    case "GET google":
      return google(env, req, false);
    case "GET google/callback":
      return google(env, req, true);
    case "GET apple":
      return apple(env, req, false);
    case "POST apple/callback":
      return apple(env, req, true);
    case "POST code":
      return sendCode(env, req, body, guest);
    case "POST verify":
      return verifyCode(env, req, body);
    case "POST logout": {
      const token = cookies(req).get(named(req, "session"));
      if (token)
        await env.DB.prepare("DELETE FROM sessions WHERE hash=?")
          .bind(await digest(token))
          .run();
      return Response.json(true, {
        headers: { "set-cookie": cookie(req, "session", "", 0) },
      });
    }
    default:
      check(false, 404);
  }
}
export async function tidy(db: D1Database, now: number) {
  await db
    .prepare("DELETE FROM login_codes WHERE created<?")
    .bind(now - 120 * MINUTE)
    .run();
  await db.prepare("DELETE FROM sessions WHERE expires<?").bind(now).run();
  await db.prepare("DELETE FROM bars WHERE until<?").bind(now).run();
  await db
    .prepare("DELETE FROM drafts WHERE created<?")
    .bind(now - 2880 * MINUTE)
    .run();
  await db
    .prepare("DELETE FROM reports WHERE closed<?")
    .bind(now - 365 * 1440 * MINUTE)
    .run();
}
