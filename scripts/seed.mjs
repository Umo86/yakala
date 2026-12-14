// Prints SQL that fills a local or private test database with sample shops and deals.
// Add a number of days to make the deals last longer: node scripts/seed.mjs 14
// Add "video" after the days to prepare a local database for scripts/video.mjs (it ends every other deal).
// It also creates owner@, staff@ and admin@yakala.test. The first two work in every shop.
import { readFileSync } from "node:fs";
const video = process.argv[3] === "video";
const words = JSON.parse(
  readFileSync(video ? "messages/tr.json" : "messages/en.json", "utf8"),
);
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
  out = video
    ? [
        "UPDATE deals SET ended=1 WHERE ended=0;",
        "UPDATE reservations SET status='cancelled',settled=created WHERE status='reserved';",
        "DELETE FROM login_codes;",
      ]
    : [];
out.push(
  "INSERT INTO profiles(id,email,is_admin) VALUES('seed-owner','owner@yakala.test',0),('seed-admin','admin@yakala.test',1),('seed-staff','staff@yakala.test',0) ON CONFLICT DO NOTHING;",
);
shops.forEach(([name, category, address, postcode, hours], pic) => {
  const id = "seed-shop-" + pic;
  out.push(
    `INSERT INTO applications(id,applicant,details,submitted) VALUES('${id}','seed-owner',${text({ name, category, address: address + ", London", postcode, phone: "02079460000", hours, logo: null, pic, registered: true, hygiene: "5" })},'${new Date(now).toISOString()}') ON CONFLICT DO NOTHING;`,
  );
  out.push(
    `UPDATE applications SET status='approved',reviewer='seed-admin' WHERE id='${id}' AND status='pending';`,
  );
  out.push(
    `UPDATE businesses SET status='trialing',trial_end=${now + 90 * 24 * HOUR} WHERE id='${id}';`,
  );
});
out.push(
  "UPDATE applications SET details=json_set(details,'$.registered',json('true'),'$.hygiene','5') WHERE id LIKE 'seed-shop-%' AND json_extract(details,'$.hygiene') IS NULL;",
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
    allergens: [
      "Wheat, sesame",
      "Wheat, milk, pistachio",
      "None",
      "Wheat, milk",
      "Wheat, milk, egg",
      "Wheat, milk, egg",
    ][shop],
    use_by: null,
    best_before: null,
    photo: "/" + shop + ".webp",
    lat: shops[shop][5],
    lng: shops[shop][6],
    grams: stock === null ? null : [400, 500, 3000, 600, 240, 450][shop],
  };
  out.push(
    `INSERT INTO deals(id,business,details,ends,stock,created) VALUES('seed-${now}-${i}','seed-shop-${shop}',${text(details)},${ends},${stock},${now});`,
  );
});
// One shop gives stamps, and a sample customer has reviewed two shops.
out.push(
  "UPDATE businesses SET features=json_insert(features,'$[#]','stamps'),stamp_goal=5,stamp_reward='A free simit' WHERE id='seed-shop-0' AND stamp_goal=0;",
  "INSERT INTO profiles(id,email) VALUES('seed-customer','customer@yakala.test') ON CONFLICT DO NOTHING;",
);
[
  [
    0,
    5,
    "Still warm when I collected it. Great value.",
    "Thank you! See you soon.",
  ],
  [0, 4, "", ""],
  [5, 5, "Friendly staff and quick collection.", ""],
].forEach(([shop, stars, said, reply], i) => {
  const id = "seed-visit-" + i,
    day = now - (i + 2) * 24 * HOUR;
  out.push(
    `INSERT INTO deals(id,business,details,ends,stock,created,ended) VALUES('${id}','seed-shop-${shop}',${text({ title: words["item" + shop], price: 300, original: 600, photo: "/" + shop + ".webp" })},${day},9,${day},1) ON CONFLICT DO NOTHING;`,
    `INSERT INTO reservations(id,deal,business,customer,quantity,price,original,grams,title,created,starts,expires,status,settled,code,nonce) VALUES('${id}','${id}','seed-shop-${shop}','seed-customer',1,300,600,400,${text(words["item" + shop])},${day},${day},${day + HOUR},'collected',${day},'SEED0${i}','${id}') ON CONFLICT DO NOTHING;`,
    `INSERT INTO reviews(reservation,business,customer,stars,words,reply,created) VALUES('${id}','seed-shop-${shop}','seed-customer',${stars},${text(said)},${text(reply)},${day}) ON CONFLICT DO NOTHING;`,
  );
});
for (const product of ["simit", "baklava", "borek"])
  out.push(
    `INSERT INTO wishes SELECT id,'${product}' FROM profiles WHERE id='seed-customer' ON CONFLICT DO NOTHING;`,
  );
// The bakery in the video has not posted its simit yet.
if (video)
  out.push(
    `UPDATE deals SET ended=1 WHERE id='seed-${now}-0';`,
    `UPDATE deals SET business='seed-shop-0' WHERE id='seed-${now}-4';`,
    "UPDATE businesses SET stamp_reward='Ücretsiz simit' WHERE id='seed-shop-0';",
    "UPDATE notices SET seen=1;",
  );
console.log(out.join("\n"));
