// Prints SQL that fills a local or private test database with sample shops and deals.
// Add a number of days to make the deals last longer: node scripts/seed.mjs 14
// It also creates owner@, staff@ and admin@yakala.test. The first two work in every shop.
import { readFileSync } from "node:fs";
const words = JSON.parse(readFileSync("messages/en.json", "utf8"));
const shops = [
  [
    "Anadolu Bakery",
    "bakery",
    "12 Green Lanes",
    "N4 1AA",
    "07:00 – 19:00",
    51.58,
    -0.098,
  ],
  [
    "Gaziantep Sweets",
    "bakery",
    "40 Harringay Road",
    "N4 1AB",
    "09:00 – 20:00",
    51.582,
    -0.096,
  ],
  [
    "Yeşil Market",
    "grocery",
    "8 St Ann’s Road",
    "N15 1AA",
    "08:00 – 22:00",
    51.585,
    -0.099,
  ],
  [
    "Mangal Kitchen",
    "food",
    "21 Turnpike Lane",
    "N8 1AA",
    "12:00 – 23:00",
    51.588,
    -0.103,
  ],
  [
    "Ada Café",
    "bakery",
    "5 High Road",
    "N22 1AA",
    "07:30 – 18:00",
    51.592,
    -0.105,
  ],
  [
    "Ege Pide",
    "food",
    "77 Wood Green Road",
    "N22 1AB",
    "11:00 – 22:00",
    51.595,
    -0.108,
  ],
];
const deals = [
  ["item0", 0, 300, 600, 4, 6],
  ["item1", 1, 500, 1000, 2, 5],
  ["item2", 2, 400, 1000, 5, 7],
  ["item3", 3, 750, 1500, 3, 8],
  ["item4", 4, 300, 750, 2, 4],
  ["item5", 5, 450, 900, 6, 8],
  ["promo3", 3, 900, 1200, null, 72],
  ["promo5", 5, 1000, 2000, null, 72],
  ["promo0", 0, 300, 400, null, 72],
];
const diets = [
  ["halal", "vegetarian", "vegan"],
  ["vegetarian"],
  ["halal", "vegetarian", "vegan"],
  ["halal"],
  ["vegetarian"],
  ["vegetarian"],
];
const text = (v) =>
  "'" +
  (typeof v === "string" ? v : JSON.stringify(v)).replaceAll("'", "''") +
  "'";
const days = Number(process.argv[2]) || 0;
const now = Date.now(),
  HOUR = 3600000,
  out = [];
out.push(
  "INSERT INTO profiles(id,email,is_admin) VALUES('seed-owner','owner@yakala.test',0),('seed-admin','admin@yakala.test',1),('seed-staff','staff@yakala.test',0) ON CONFLICT DO NOTHING;",
);
shops.forEach(([name, category, address, postcode, hours], pic) => {
  const id = "seed-shop-" + pic;
  out.push(
    `INSERT INTO applications(id,applicant,details,submitted) VALUES('${id}','seed-owner',${text({ name, category, address: address + ", London", postcode, phone: "02079460000", hours, logo: null, pic })},'${new Date(now).toISOString()}') ON CONFLICT DO NOTHING;`,
  );
  out.push(
    `UPDATE applications SET status='approved',reviewer='seed-admin' WHERE id='${id}' AND status='pending';`,
  );
  out.push(
    `UPDATE businesses SET status='trialing',trial_end=${now + 90 * 24 * HOUR} WHERE id='${id}';`,
  );
});
out.push(
  "INSERT INTO memberships SELECT 'seed-staff',id,'staff' FROM businesses WHERE id LIKE 'seed-shop-%' ON CONFLICT DO NOTHING;",
);
deals.forEach(([key, shop, price, original, stock, hours], i) => {
  const starts = new Date(now - HOUR).toISOString(),
    ends = now + (days * 24 || hours) * HOUR;
  const details = {
    title: words[key],
    price,
    original,
    category: shops[shop][1],
    stock,
    minutes: 60,
    starts,
    ends: new Date(ends).toISOString(),
    tags: diets[shop],
    description: "",
    allergens: "Ask staff",
    use_by: null,
    best_before: null,
    photo: "/" + shop + ".webp",
    lat: shops[shop][5],
    lng: shops[shop][6],
  };
  out.push(
    `INSERT INTO deals(id,business,details,ends,stock,created) VALUES('seed-${now}-${i}','seed-shop-${shop}',${text(details)},${ends},${stock},${now});`,
  );
});
console.log(out.join("\n"));
