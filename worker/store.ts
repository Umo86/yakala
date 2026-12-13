import { categories } from "../lib/business";
export function check(
  ok: unknown,
  status = 400,
  message = "invalid",
): asserts ok {
  if (!ok) throw Response.json({ message, code: message }, { status });
}
const text = (x: unknown, max = 350, min = 1) =>
  typeof x === "string" && x.trim().length >= min && x.length <= max;
const image = (x: string, max: number) =>
  text(x, max) && /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(x);
const integer = (x: number, max: number) =>
  Number.isInteger(x) && x >= 1 && x <= max;
function local(d: Date) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  })
    .format(d)
    .replace(" ", "T");
}
export function trial(now: Date) {
  const d = new Date(local(now) + "Z"),
    day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + 4, 0);
  d.setUTCDate(Math.min(day, d.getUTCDate()));
  const summer = new Date(+d - 3600000);
  return (
    (local(summer) === d.toISOString().slice(0, 19) ? +summer : +d) +
    now.getUTCMilliseconds()
  );
}
function application(d: any) {
  const { name, category, address, postcode, phone, hours, logo } = d;
  check(
    text(name, 90, 2) &&
      categories.includes(category) &&
      text(address, 180, 3) &&
      text(hours) &&
      text(phone, 24) &&
      /^([+]44|0)\d{9,10}$/.test(phone) &&
      text(postcode, 10) &&
      /^[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}$/.test(postcode) &&
      (logo === null || image(logo, 90000)),
  );
  return JSON.stringify({
    name: name.trim(),
    category,
    address,
    postcode: postcode.replace(/\s/g, "").replace(/(.{3})$/, " $1"),
    phone,
    hours,
    logo,
  });
}
function listing(d: any) {
  const {
    title,
    price,
    original,
    category,
    stock,
    minutes,
    starts,
    ends,
    tags,
    description,
    allergens,
    use_by,
    best_before,
    photo,
    lat,
    lng,
  } = d;
  check(
    text(title, 150, 2) &&
      integer(original, 1000000) &&
      integer(price, original - 1) &&
      categories.includes(category) &&
      (stock === null || integer(stock, 9999)) &&
      integer(minutes, 1440),
  );
  check(
    text(starts, 30) &&
      text(ends, 30) &&
      Date.parse(ends) > Math.max(Date.now(), Date.parse(starts)),
  );
  check(
    Array.isArray(tags) &&
      tags.length <= 3 &&
      tags.every((t) => ["halal", "vegan", "vegetarian"].includes(t)),
  );
  check(
    text(description, 2000, 0) &&
      text(
        allergens,
        1000,
        ["bakery", "food", "grocery"].includes(category) ? 1 : 0,
      ) &&
      image(photo, 400000),
  );
  for (const day of [use_by, best_before])
    check(
      day === null ||
        (text(day, 10) &&
          /^\d{4}-\d\d-\d\d$/.test(day) &&
          new Date(day).toISOString().startsWith(day)),
    );
  check(!use_by || local(new Date(ends)).slice(0, 10) <= use_by);
  check(
    Number.isFinite(lat) &&
      Math.abs(lat) <= 90 &&
      Number.isFinite(lng) &&
      Math.abs(lng) <= 180,
  );
  return JSON.stringify({
    title,
    price,
    original,
    category,
    stock,
    minutes,
    starts,
    ends,
    tags,
    description,
    allergens,
    use_by,
    best_before,
    photo,
    lat,
    lng,
  });
}
export async function market(db: D1Database) {
  const { results } = await db
    .prepare(
      "SELECT d.id,d.business,d.details,a.details AS store FROM deals d JOIN active_shops b ON d.business=b.id JOIN applications a ON a.id=b.id WHERE d.ended=0 AND d.ends>? ORDER BY d.ends LIMIT 50",
    )
    .bind(Date.now())
    .all<any>();
  return results.map((r) => {
    const { name, address, postcode, hours, logo, bio, publicPhone, category } =
      JSON.parse(r.store);
    return {
      deal: { ...JSON.parse(r.details), id: r.id, business_id: r.business },
      shop: name,
      logo,
      bio,
      publicPhone,
      category,
      address,
      postcode,
      hours,
    };
  });
}
export async function execute(
  db: D1Database,
  uid: string,
  action: string,
  body: any,
) {
  const q = (sql: string, ...params: any[]) => db.prepare(sql).bind(...params);
  const user = await q("SELECT * FROM profiles WHERE id=?", uid).first<any>();
  check(user, 403);
  const { details, target, shop, review, verdict, note } = body;
  switch (action) {
    case "me":
      return {
        uid,
        email: user.email,
        assigned: [
          "customer",
          ...(user.is_admin ? ["admin"] : []),
          ...(
            await q(
              "SELECT DISTINCT role FROM memberships WHERE profile=?",
              uid,
            ).all<any>()
          ).results.map((x) => x.role),
        ],
      };
    case "applications": {
      check(!review || user.is_admin, 403);
      return (
        await q(
          "SELECT id,details,submitted,status,applicant,reason FROM applications WHERE applicant=? OR ?=1 ORDER BY submitted DESC LIMIT 100",
          uid,
          review ? 1 : 0,
        ).all<any>()
      ).results.map(({ details, ...r }) => ({ ...JSON.parse(details), ...r }));
    }
    case "apply_business": {
      check(details);
      const id = crypto.randomUUID();
      try {
        const r = await q(
          "INSERT INTO applications(id,applicant,details,submitted) SELECT ?,?,?,? WHERE (SELECT count(*) FROM applications WHERE applicant=? AND submitted>?)<5",
          id,
          uid,
          application(details),
          new Date().toISOString(),
          uid,
          new Date(Date.now() - 86400000).toISOString(),
        ).run();
        check(r.meta.changes, 429, "submission_limit");
      } catch (e) {
        if (String(e).includes("UNIQUE")) check(false, 409, "duplicate");
        throw e;
      }
      return id;
    }
    case "review_business": {
      check(user.is_admin, 403);
      check(
        text(target) &&
          (verdict === "approved" ||
            (verdict === "rejected" && text(note, 500))),
      );
      const now = new Date();
      const result = await q(
        "UPDATE applications SET status=?,reason=?,reviewer=?,reviewed=? WHERE id=? AND status='pending' AND applicant<>?",
        verdict,
        verdict === "approved" ? null : note,
        uid,
        +now,

        target,
        uid,
      ).run();
      check(result.meta.changes, 409);
      return true;
    }
    case "profile": {
      check(
        text(shop) &&
          details &&
          text(details.bio, 300, 0) &&
          text(details.hours, 350, 3) &&
          typeof details.publicPhone === "string" &&
          (details.publicPhone === "" ||
            /^([+]44|0)\d{9,10}$/.test(details.publicPhone)),
      );
      const result = await q(
        "UPDATE applications SET details=json_set(details,'$.bio',?,'$.hours',?,'$.publicPhone',?) WHERE id=? AND EXISTS (SELECT 1 FROM memberships WHERE profile=? AND business=? AND role='owner')",
        details.bio,
        details.hours,
        details.publicPhone,
        shop,
        uid,
        shop,
      ).run();
      check(result.meta.changes, 403);
      return true;
    }
    case "my_shops":
      return (
        await q(
          "SELECT b.id,a.details,b.trial_end,b.subscription,m.role,s.id AS enabled FROM memberships m JOIN businesses b ON m.business=b.id JOIN applications a ON a.id=b.id LEFT JOIN active_shops s ON s.id=b.id WHERE profile=?",
          uid,
        ).all<any>()
      ).results.map((r) => ({
        ...JSON.parse(r.details),
        id: r.id,
        enabled: !!r.enabled,
        role: r.role,
        ...(r.role === "owner"
          ? { trial_end: r.trial_end, customer: !!r.subscription }
          : {}),
      }));
    case "publish_deal": {
      check(details && text(shop) && (!target || text(target)));
      const data = listing(details),
        ends = Date.parse(details.ends);
      const access =
        "SELECT 1 FROM memberships m JOIN active_shops b ON b.id=m.business WHERE m.profile=? AND m.business=?";
      const r = target
        ? await q(
            "UPDATE deals SET details=?,ends=? WHERE id=? AND business=? AND ended=0 AND ends>? AND EXISTS (" +
              access +
              ")",
            data,
            ends,
            target,
            shop,
            Date.now(),
            uid,
            shop,
          ).run()
        : await q(
            "INSERT INTO deals(id,business,details,ends) SELECT ?,?,?,? WHERE EXISTS (" +
              access +
              ")",
            crypto.randomUUID(),
            shop,
            data,
            ends,
            uid,
            shop,
          ).run();
      check(r.meta.changes, 403);
      return true;
    }
    case "end_deal": {
      check(text(target));
      const r = await q(
        "UPDATE deals SET ended=1 WHERE id=? AND business IN (SELECT business FROM memberships WHERE profile=?)",
        target,
        uid,
      ).run();
      check(r.meta.changes, 403);
      return true;
    }
    default:
      check(false, 404);
  }
}
