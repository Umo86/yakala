import { boot } from "./install";
import { catalog, Deal, centres } from "./catalog";
import { db } from "../app/account";
import { openNow } from "./features";
export type Point = { lat: number; lng: number };
export type Shop = {
  logo?: string;
  category?: string;
  bio?: string;
  publicPhone?: string;
  booking?: string;
  rescued?: number;
  role?: string;
  trial_end?: number;
  customer?: boolean;
  enabled?: boolean;
  id: string;
  name: string;
  address: string;
  hours: string;
  postcode: string;
  pic?: number;
  featured?: boolean;
  suspended?: string | null;
  free_until?: number;
  followers?: number;
  tell?: boolean;
  nudge?: string;
  spot?: Point | null;
  features?: string[];
  rule?: { goal: number; reward: string };
  hygiene?: string;
  registered?: boolean;
  rating?: number | null;
  ratings?: number;
  stamps?: { goal: number; reward: string } | null;
  brand?: string;
  parent?: string | null;
  main_shop?: string | null;
};
export { centres };
export const diet = ["halal", "vegetarian", "vegan"];
export const tags = [...diet, "dine_in", "takeaway", "now"];
export const blank = {
  category: "",
  area: "",
  max: "",
  radius: "",
  tags: [] as string[],
};
export type Filter = typeof blank;
// The parts of London where most of our shops are.
const places: Record<string, string> = {
  E2: "Bethnal Green",
  E5: "Clapton",
  E8: "Dalston",
  E9: "Hackney",
  E17: "Walthamstow",
  EN1: "Enfield",
  EN3: "Enfield",
  N1: "Islington",
  N4: "Green Lanes",
  N8: "Hornsey",
  N9: "Edmonton",
  N13: "Palmers Green",
  N15: "Harringay",
  N16: "Stoke Newington",
  N17: "Tottenham",
  N18: "Edmonton",
  N21: "Winchmore Hill",
  N22: "Wood Green",
};
/** The first half of the postcode in an address: "N4" from "…, N4 1AA". */
export function district(address = "") {
  const full = [
    ...address
      .toUpperCase()
      .matchAll(/\b([A-Z]{1,2}\d[A-Z\d]?) ?\d[A-Z]{2}\b/g),
  ].at(-1);
  // The sample shops only have the first half.
  return (
    (full || address.match(/\b([A-Z]{1,2}\d[A-Z\d]?)(?=, London$)/))?.[1] || ""
  );
}
export const placeName = (code: string) =>
  places[code] ? places[code] + ", " + code : code;
export const distances = (p: Point, q: Point) =>
  Math.round(
    690 *
      Math.hypot(
        p.lat - q.lat,
        (p.lng - q.lng) * Math.cos((p.lat * Math.PI) / 180),
      ),
  ) / 10;
// Building a formatter is slow on phones, so it is built once.
const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/London",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export const london = (date = new Date()) =>
  clock.format(date).replace(" ", "T");
export function instant(text: string) {
  const base = new Date(text + "Z");
  for (const n of [0, 3600000]) {
    const d = new Date(base.getTime() - n);
    if (london(d) === text) return d.toISOString();
  }
  throw Error("date");
}
export const windowText = (a: string, b: string) =>
  london(new Date(a)).slice(5).replace("T", " ") +
  " – " +
  london(new Date(b))
    .slice(
      a.slice(0, 10) === b.slice(0, 10) &&
        london(new Date(a)).slice(0, 10) === london(new Date(b)).slice(0, 10)
        ? 11
        : 5,
    )
    .replace("T", " ");
export function enrich(d: Deal): Deal {
  if (d.title) return d;
  const i = d.pic;
  return {
    ...d,
    shopId: i === 0 ? "sample" : "sample-" + i,
    offer: !d.stock,
    lat: [51.58, 51.582, 51.585, 51.588, 51.592, 51.595][i],
    lng: [-0.098, -0.096, -0.099, -0.103, -0.105, -0.108][i],
    address:
      [
        "Green Lanes, N4",
        "Harringay, N4",
        "St Ann’s Road, N15",
        "Turnpike Lane, N8",
        "High Road, N22",
        "Wood Green, N22",
      ][i] + ", London",
    hours: [
      "07:00 – 19:00",
      "09:00 – 20:00",
      "08:00 – 22:00",
      "12:00 – 23:00",
      "07:30 – 18:00",
      "11:00 – 22:00",
    ][i],
    category: ["bakery", "bakery", "grocery", "food", "bakery", "food"][i],
    tags: [
      diet,
      ["vegetarian"],
      diet,
      ["halal"],
      ["vegetarian"],
      ["vegetarian"],
    ][i],
    minutes: 60,
    photo: "/" + i + ".webp",
  };
}
export const example: Shop = {
  id: "sample",
  name: "Anadolu Bakery",
  address: "Green Lanes, London",
  postcode: "N4 1AA",
  hours: "07:00 – 19:00",
  category: "bakery",
};
export const getDemo = (): Deal[] =>
  JSON.parse(sessionStorage.getItem("yakala-posts") || "[]");
export const putDemo = (rows: Deal[]) =>
  sessionStorage.setItem("yakala-posts", JSON.stringify(rows));
export async function shops(): Promise<Shop[]> {
  if (!db)
    return [
      ...JSON.parse(
        sessionStorage.getItem("yakala-applications-v2") || "[]",
      ).filter((a: any) => a.status === "approved"),
      example,
    ];
  const { data, error } = await db.rpc("my_shops");
  if (error) throw error;
  return data;
}
// Which shop icon to show when there is no logo.
const icons: Record<string, number> = { bakery: 0, grocery: 2, food: 3 };
export function convert(d: any, s: Shop): Deal {
  const day = london().slice(0, 10),
    from = london(new Date(d.starts)),
    to = london(new Date(d.ends)),
    today = from.startsWith(day) && to.startsWith(day);
  return {
    ...d,
    pic: s.pic ?? icons[s.category || ""] ?? -1,
    today,
    shop: s.name,
    logo: s.logo,
    bio: s.bio,
    publicPhone: s.publicPhone,
    booking: s.booking,
    rescued: s.rescued,
    shopCategory: s.category,
    shopId: s.id,
    brand: s.brand,
    featured: s.featured,
    hygiene: s.hygiene,
    rating: s.rating,
    ratings: s.ratings,
    stamps: s.stamps,
    address: s.address + ", " + s.postcode,
    hours: s.hours,
    price: d.price / 100,
    old: d.original / 100,
    base: (d.base ?? d.price) / 100,
    offer: d.stock === null,
    stock: d.stock ?? 0,
    discount: Math.round(100 - (100 * d.price) / d.original),
    time: today
      ? from.slice(11) + " – " + to.slice(11)
      : windowText(d.starts, d.ends),
    end: Date.parse(d.ends),
    distance: centres.map((p) => distances(d, p)),
  };
}
/** The answer the page asked for while the app was loading, used once. */
async function firstDeals() {
  const data = await boot().firstDeals;
  boot().firstDeals = null;
  return data ? { data, error: null } : db!.rpc("marketplace");
}
/** All open deals. With `early`, also those that open within a day. */
export async function market(early = false): Promise<Deal[]> {
  if (!db)
    return [...getDemo(), ...catalog.map(enrich)].map((d) => ({
      ...d,
      ...JSON.parse(sessionStorage.getItem("profile-" + d.shopId) || "{}"),
    }));
  const [{ data, error }, soon] = await Promise.all([
    firstDeals(),
    early ? db.rpc("early_deals") : { data: [] },
  ]);
  if (error) throw error;
  // A deal can open between the two answers.
  const known = new Set(data.map((r: any) => r.deal.id));
  return [
    ...(soon.data || []).filter((r: any) => !known.has(r.deal.id)),
    ...data,
  ].map(({ deal, shop, ...s }: any) =>
    convert(deal, { ...s, id: deal.business_id, name: shop }),
  );
}
export function matches(d: Deal, filter: Filter, miles: number, now: number) {
  const { category, area, max, radius, tags } = filter;
  const time = london(new Date(now)).slice(-5);
  return (
    (!category || d.category === category) &&
    (!area || district(d.address) === area) &&
    (!max || d.price <= Number(max)) &&
    (!radius || miles <= Number(radius)) &&
    tags.every((tag) =>
      tag === "now"
        ? d.starts
          ? Date.parse(d.starts) <= now && openNow(d, now)
          : time >= d.time.slice(0, 5) &&
            time < d.time.slice(-5) &&
            (!d.offer ||
              ![0, 6].includes(
                new Date(
                  london(new Date(now)).slice(0, 10) + "T12:00Z",
                ).getUTCDay(),
              ))
        : tag === "dine_in" || tag === "takeaway"
          ? d.serve === tag || d.serve === "both"
          : d.tags?.includes(tag),
    )
  );
}
export async function lookup(code: string): Promise<Point> {
  const normalized = code.toUpperCase().replace(/\s/g, "");
  if (!/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(normalized)) throw Error();
  const r = await fetch("https://api.postcodes.io/postcodes/" + normalized, {
    signal: AbortSignal.timeout(8000),
  });
  const { result } = (await r.json()) as {
    result?: { latitude: number; longitude: number };
  };
  if (!Number.isFinite(result?.latitude) || !Number.isFinite(result?.longitude))
    throw Error();
  return { lat: result.latitude, lng: result.longitude };
}
export function gps(): Promise<Point> {
  return new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lng: coords.longitude }),
      reject,
      { timeout: 9000, maximumAge: 300000 },
    ),
  );
}
export async function photoData(file: File) {
  if (
    file.size > 5242880 ||
    !["image/jpeg", "image/webp", "image/png"].includes(file.type)
  )
    throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    const c = document.createElement("canvas");
    c.width = 900;
    c.height = 500;
    const scale = Math.max(c.width / bitmap.width, c.height / bitmap.height);
    c.getContext("2d")!.drawImage(
      bitmap,
      (900 - bitmap.width * scale) / 2,
      (500 - bitmap.height * scale) / 2,
      bitmap.width * scale,
      bitmap.height * scale,
    );
    const data = c.toDataURL("image/webp", 0.75);
    if (data.length > 400000 || !data.startsWith("data:image/webp;"))
      throw Error();
    return data;
  } finally {
    bitmap.close();
  }
}
