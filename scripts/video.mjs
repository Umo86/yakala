// Records the Turkish demo video from the real app, so it can be made again after a design change.
// Needs Google Chrome and a local connected app with sample data. See the README.
//   SERVER_LOG=.wrangler/dev.log node scripts/video.mjs [output.mp4]
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
const APP = process.env.TEST_URL || "http://127.0.0.1:8790",
  LOG = process.env.SERVER_LOG || ".wrangler/dev.log",
  OUT = process.argv[2] || "demo/yakala-tanitim-tr.mp4";
const W = 390,
  H = 740;
const product = "Taze simit paketi (4 adet)";

const browser = await chromium.launch({
  channel: "chrome",
  // Chrome names its own buttons, such as the one that picks a photo.
  args: ["--lang=tr"],
});
const pictures = [],
  shots = [];
let caption = "",
  scene = 0;

async function open() {
  const context = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: 2,
    isMobile: true,
    locale: "tr-TR",
    timezoneId: "Europe/London",
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  // No red lines under Turkish words.
  await page.addInitScript(() =>
    document.documentElement.setAttribute("spellcheck", "false"),
  );
  page.setDefaultTimeout(15000);
  await page.goto(APP);
  await page.locator("article").first().waitFor();
  return page;
}
async function signIn(page, email) {
  const dialog = page.getByRole("dialog"),
    mark = "Local sign-in code for " + email + ": ",
    codes = () => readFileSync(LOG, "utf8").split(mark).slice(1),
    before = codes().length;
  await dialog.getByLabel("Email").fill(email);
  await dialog.getByRole("button", { name: "Email me a code" }).click();
  const field = dialog.getByLabel("6-digit code");
  await field.waitFor();
  let code = "";
  while (!/^\d{6}$/.test(code)) {
    await page.waitForTimeout(200);
    code = (codes()[before] || "").slice(0, 6);
  }
  await field.fill(code);
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  await field.waitFor({ state: "hidden" });
}
const turkish = async (page) => {
  await page.evaluate(() => (localStorage.lang = "tr"));
  await page.reload();
  await page.locator("article").first().waitFor();
  await page.waitForTimeout(800);
};

// Each picture stays on screen for some milliseconds, so nothing depends on how fast this runs.
async function snap(page, ms, tap) {
  pictures.push(
    await page.screenshot({ type: "jpeg", quality: 93, caret: "initial" }),
  );
  shots.push({ picture: pictures.length - 1, ms, caption, scene, tap });
}
async function glide(page, to) {
  const from = await page.evaluate(() => scrollY),
    end = await page.evaluate(
      (y) =>
        Math.max(
          0,
          Math.min(y, document.documentElement.scrollHeight - innerHeight),
        ),
      to,
    );
  if (Math.abs(end - from) < 8) return;
  const steps = 16;
  for (let i = 1; i <= steps; i++) {
    const k = i / steps,
      ease = k * k * (3 - 2 * k);
    await page.evaluate(
      (y) => scrollTo({ top: y, behavior: "instant" }),
      from + (end - from) * ease,
    );
    await snap(page, 34);
  }
}
/** Scrolls so that the element sits at a comfortable height. */
async function show(page, target, height = 0.42) {
  const box = await target.boundingBox();
  const y = await page.evaluate(() => scrollY);
  await glide(page, y + box.y + box.height / 2 - H * height);
}
async function tap(page, target, act, wait = 500) {
  const box = await target.boundingBox();
  await snap(page, 650, [box.x + box.width / 2, box.y + box.height / 2]);
  await (act ? act() : target.click());
  await page.waitForTimeout(wait);
}
async function type(page, target, text, each = 75) {
  await tap(page, target, undefined, 150);
  await target.fill("");
  for (const letter of text) {
    await target.pressSequentially(letter);
    await snap(page, each);
  }
  await snap(page, 450);
}

// The owner posts a deal.
const owner = await open();
await owner.getByRole("button", { name: "Sign in" }).first().click();
await signIn(owner, "owner@yakala.test");
await turkish(owner);
await owner.getByRole("button", { name: "Hesabım" }).first().click();
await owner
  .getByRole("dialog")
  .getByRole("button", { name: "Fırsatları yönet", exact: true })
  .click();
const chooser = owner.getByLabel("Mağaza seçin");
await chooser.waitFor();
await chooser.selectOption("seed-shop-0");
await owner.waitForTimeout(1200);

const post = owner.getByRole("button", { name: "Fırsat ekle" });
caption = "“Fırsat ekle” düğmesine dokunun";
await snap(owner, 1300);
await show(owner, post);
await tap(owner, post, undefined, 800);

scene++;
caption = "Ürünün fotoğrafını ekleyin";
const photo = owner.getByLabel("Ürün fotoğrafı");
await show(owner, photo, 0.3);
await snap(owner, 700);
await tap(
  owner,
  photo,
  () => photo.setInputFiles("public/0.webp"),
  // The photo is made smaller before it appears.
  1200,
);
await snap(owner, 1300);

caption = "Ürünün adını yazın";
const field = (name) => owner.locator(`[name=${name}]`);
await show(owner, field("title"));
await type(owner, field("title"), product, 62);

caption = "Normal fiyatı yazın, indirimi seçin";
await show(owner, field("original"));
await type(owner, field("original"), "6", 250);
await tap(owner, owner.getByRole("button", { name: "%50 indirim" }));
if ((await field("price").inputValue()) !== "3.00") throw Error("price");
await snap(owner, 1200);

caption = "Kaç adet kaldığını yazın";
await show(owner, field("stock"));
await type(owner, field("stock"), "8", 250);

caption = "Alerjenleri yazın";
await show(owner, field("allergens"));
await type(owner, field("allergens"), "Buğday, susam", 70);

caption = "Tarihi kontrol edip onaylayın";
await show(owner, field("confirmed"), 0.45);
await snap(owner, 900);
await tap(owner, field("confirmed"));
await snap(owner, 500);

caption = "“Yayınla” düğmesine dokunun";
const publish = owner.getByRole("button", { name: "Yayınla", exact: true });
await show(owner, publish, 0.6);
await snap(owner, 900);
await tap(owner, publish, undefined, 1500);
const mine = owner.locator("article").filter({ hasText: product }).first();
await mine.waitFor();
scene++;
caption = "Hazır! Fırsatınız yayında";
const top = await mine.boundingBox();
await owner.evaluate((y) => scrollTo({ top: scrollY + y }), top.y - 24);
await owner.waitForTimeout(500);
await snap(owner, 2200);

// A customer finds it and reserves.
const customer = await open();
await customer.getByRole("button", { name: "Sign in" }).first().click();
await signIn(customer, "video" + Date.now() + "@yakala.test");
await turkish(customer);
scene++;
caption = "Yakındaki müşteriler fırsatınızı görür";
await snap(customer, 1500);
const card = customer.locator("article").filter({ hasText: product }).first();
await show(customer, card, 0.5);
await snap(customer, 1300);
await tap(customer, card.locator(".card"), undefined, 900);

scene++;
caption = "Müşteri uygulamadan ayırtır";
const reserve = customer
  .getByRole("dialog")
  .getByRole("button", { name: /^Rezerve et/ });
await snap(customer, 1500);
await reserve.scrollIntoViewIfNeeded();
scene++;
await snap(customer, 700);
await tap(customer, reserve, undefined, 500);
const qr = customer.getByAltText("Teslim QR kodu");
await qr.waitFor();
await customer.waitForTimeout(700);
scene++;
caption = "Mağazada kodunu gösterir, size öder";
const at = await qr.boundingBox();
await customer.evaluate(
  (y) => scrollTo({ top: scrollY + y }),
  at.y + at.height / 2 - H * 0.45,
);
await customer.waitForTimeout(300);
await snap(customer, 3200);

// Puts the pictures, captions and taps together and saves them as a video.
const studio = await browser.newPage();
const serve = (body, contentType) => (route) =>
  route.fulfill({ body, contentType });
const fonts = "node_modules/@fontsource-variable/dm-sans/files/dm-sans-";
await studio.route("http://localhost:9/**", (route) => {
  const path = new URL(route.request().url()).pathname;
  if (path.startsWith("/p/"))
    return serve(pictures[+path.slice(3)], "image/jpeg")(route);
  if (path === "/mark.svg")
    return serve(readFileSync("public/mark.svg"), "image/svg+xml")(route);
  if (path.startsWith("/font/"))
    return serve(
      readFileSync(fonts + path.slice(6) + "-wght-normal.woff2"),
      "font/woff2",
    )(route);
  return serve("<!doctype html><title>studio</title>", "text/html")(route);
});
await studio.goto("http://localhost:9/");
const { seconds, data } = await studio.evaluate(makeVideo, { shots, W, H });
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, Buffer.from(data, "base64"));
console.log(OUT, seconds.toFixed(1) + " s", pictures.length + " pictures");
await browser.close();

/** Runs inside the browser. */
async function makeVideo({ shots, W, H }) {
  const FPS = 30,
    width = 1080,
    height = 1920,
    INTRO = 2800,
    OUTRO = 4200,
    FADE = 280;
  for (const name of ["latin", "latin-ext"]) {
    const face = new FontFace("Sans " + name, `url(/font/${name})`, {
      weight: "100 1000",
    });
    document.fonts.add(await face.load());
  }
  const font = (weight, size) =>
    `${weight} ${size}px "Sans latin", "Sans latin-ext", sans-serif`;
  const picture = async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return image;
  };
  const mark = await picture("/mark.svg"),
    images = [];
  for (const shot of shots) images.push(await picture("/p/" + shot.picture));
  let total = INTRO;
  for (const shot of shots) {
    shot.from = total;
    total += shot.ms;
  }
  const end = total;
  total += OUTRO;

  const canvas = new OffscreenCanvas(width, height),
    c = canvas.getContext("2d", { alpha: false });
  const scale = 1.98,
    px = (width - W * scale) / 2,
    py = 356;
  const back = () => {
    const g = c.createLinearGradient(0, 0, width, height);
    g.addColorStop(0, "#0b5a3d");
    g.addColorStop(1, "#063527");
    c.fillStyle = g;
    c.fillRect(0, 0, width, height);
  };
  function lines(text, size, weight, max) {
    c.font = font(weight, size);
    const out = [""];
    for (const word of text.split(" ")) {
      const next = (out.at(-1) + " " + word).trim();
      if (c.measureText(next).width > max && out.at(-1)) out.push(word);
      else out[out.length - 1] = next;
    }
    return out;
  }
  function words(text, y, size, weight, colour, max = 940) {
    let rows = lines(text, size, weight, max);
    // Lines of about the same length, with no single word left over.
    for (let m = max - 20; m > max / 2; m -= 20) {
      const tighter = lines(text, size, weight, m);
      if (tighter.length > rows.length) break;
      rows = tighter;
    }
    const step = size * 1.17;
    c.fillStyle = colour;
    c.textAlign = "center";
    c.textBaseline = "middle";
    rows.forEach((row, i) =>
      c.fillText(row, width / 2, y + (i - (rows.length - 1) / 2) * step),
    );
  }
  const clamp = (n) => Math.max(0, Math.min(1, n));
  const out = (n) => 1 - (1 - clamp(n)) ** 3;
  const note =
    "Görüntülerdeki işletme ve fiyatlar örnektir. Video kısaltılmıştır.";
  function intro() {
    back();
    // Complete from the first frame, which is also the picture people see before they press play.
    c.drawImage(mark, width / 2 - 110, 560, 220, 220);
    words("Yakala", 880, 112, 820, "white");
    words(
      "Kalan ürününüzü kolayca satışa çıkarın",
      1120,
      76,
      760,
      "#cbfa8c",
      900,
    );
  }
  function outro(t) {
    back();
    c.globalAlpha = out(t / 500);
    words("Kalan ürünleriniz çöpe gitmesin", 700, 92, 800, "white", 900);
    c.globalAlpha = out((t - 450) / 500);
    c.drawImage(mark, width / 2 - 80, 940, 160, 160);
    words("İşletmenizi Yakala’ya ekleyin", 1230, 62, 720, "#cbfa8c", 900);
    c.globalAlpha = 1;
    words(note, 1780, 30, 500, "#b9d6c9", 900);
  }
  function phone(i, t) {
    const shot = shots[i];
    c.save();
    c.fillStyle = "#04231a";
    c.beginPath();
    c.roundRect(px - 16, py - 16, W * scale + 32, H * scale + 32, 68);
    c.fill();
    c.beginPath();
    c.roundRect(px, py, W * scale, H * scale, 54);
    c.clip();
    const put = (image) => c.drawImage(image, px, py, W * scale, H * scale);
    // A new screen fades in over the last one.
    const first = shots.findIndex((s) => s.scene === shot.scene),
      k = first ? clamp((t - shots[first].from) / FADE) : 1;
    if (k < 1) put(images[first - 1]);
    c.globalAlpha = k;
    put(images[i]);
    c.globalAlpha = 1;
    if (shot.tap) {
      const n = clamp((t - shot.from) / shot.ms),
        x = px + shot.tap[0] * scale,
        y = py + shot.tap[1] * scale,
        press = clamp((n - 0.35) / 0.65);
      c.globalAlpha = clamp(n / 0.25) * 0.45;
      c.fillStyle = "#0b3d2b";
      c.beginPath();
      c.arc(x, y, 40 - 10 * Math.sin(Math.PI * press), 0, 7);
      c.fill();
      // A white edge keeps it visible on green buttons.
      for (const [colour, line] of [
        ["white", 13],
        ["#0b3d2b", 6],
      ]) {
        c.strokeStyle = colour;
        c.lineWidth = line;
        c.globalAlpha = clamp(n / 0.25) * (1 - clamp((n - 0.85) / 0.15));
        c.beginPath();
        c.arc(x, y, 40 + 34 * press, 0, 7);
        c.stroke();
      }
    }
    c.restore();
  }
  function caption(i, t) {
    let first = i;
    while (first && shots[first - 1].caption === shots[i].caption) first--;
    const k = out((t - shots[first].from) / 350);
    c.globalAlpha = k;
    words(shots[i].caption, 180 + 22 * (1 - k), 70, 780, "white", 960);
    c.globalAlpha = 1;
  }
  let at = 0;
  function middle(t) {
    while (at < shots.length - 1 && t >= shots[at + 1].from) at++;
    back();
    phone(at, t);
    caption(at, t);
  }
  function draw(t) {
    if (t < INTRO) intro();
    else if (t < end) middle(t);
    else outro(t - end);
  }

  const samples = [];
  let config, failed;
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      if (meta?.decoderConfig) config = meta.decoderConfig;
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      samples.push({ bytes, key: chunk.type === "key", at: chunk.timestamp });
    },
    error: (e) => (failed = e),
  });
  encoder.configure({
    codec: "avc1.640028",
    width,
    height,
    framerate: FPS,
    bitrate: 6_000_000,
    avc: { format: "avc" },
    latencyMode: "quality",
  });
  const frames = Math.round((total / 1000) * FPS);
  for (let n = 0; n < frames; n++) {
    draw((n * 1000) / FPS);
    const frame = new VideoFrame(canvas, {
      timestamp: Math.round((n * 1e6) / FPS),
      duration: Math.round(1e6 / FPS),
    });
    // A complete picture once a new screen has faded in, so that nothing smears.
    const fresh = shots.some(
      (s, i) =>
        (!i || shots[i - 1].scene !== s.scene) &&
        [0, FADE].some((d) => Math.ceil(((s.from + d) * FPS) / 1000) === n),
    );
    encoder.encode(frame, { keyFrame: n % (FPS * 2) === 0 || fresh });
    frame.close();
    while (encoder.encodeQueueSize > 8)
      await new Promise((done) => setTimeout(done, 5));
    if (failed) throw failed;
  }
  await encoder.flush();
  if (failed) throw failed;
  if (samples.length !== frames) throw Error("missing frames");
  if (samples.some((s, i) => i && s.at <= samples[i - 1].at))
    throw Error("frames out of order");

  // A plain MP4 file: the index first, then every frame in order.
  const join = (parts) => {
    const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let i = 0;
    for (const p of parts) {
      all.set(p, i);
      i += p.length;
    }
    return all;
  };
  const u32 = (...n) =>
      Uint8Array.from(
        n.flatMap((v) => [
          v >>> 24,
          (v >>> 16) & 255,
          (v >>> 8) & 255,
          v & 255,
        ]),
      ),
    u16 = (...n) => Uint8Array.from(n.flatMap((v) => [v >> 8, v & 255])),
    text = (s) => Uint8Array.from(s, (l) => l.charCodeAt(0)),
    box = (name, ...parts) => {
      const body = join(parts);
      return join([u32(body.length + 8), text(name), body]);
    };
  const zero = (n) => new Uint8Array(n),
    unit = 512,
    scaleOf = FPS * unit,
    length = frames * unit,
    matrix = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
  const colour = config.colorSpace || {};
  const code = { bt709: 1, bt470bg: 5, smpte170m: 6, "iec61966-2-1": 13 };
  const index = (offset) =>
    box(
      "moov",
      box(
        "mvhd",
        u32(0, 0, 0, scaleOf, length, 0x10000),
        u16(0x100),
        zero(10),
        matrix,
        zero(24),
        u32(2),
      ),
      box(
        "trak",
        box(
          "tkhd",
          u32(3, 0, 0, 1, 0, length),
          zero(16),
          matrix,
          u32(width << 16, height << 16),
        ),
        box(
          "mdia",
          // Turkish
          box("mdhd", u32(0, 0, 0, scaleOf, length), u16(0x52b2, 0)),
          box("hdlr", u32(0, 0), text("vide"), zero(12), text("Yakala\0")),
          box(
            "minf",
            box("vmhd", u32(1), zero(8)),
            box("dinf", box("dref", u32(0, 1), box("url ", u32(1)))),
            box(
              "stbl",
              box(
                "stsd",
                u32(0, 1),
                box(
                  "avc1",
                  zero(6),
                  u16(1),
                  zero(16),
                  u16(width, height),
                  u32(0x480000, 0x480000, 0),
                  u16(1),
                  zero(32),
                  u16(24, 0xffff),
                  box("avcC", new Uint8Array(config.description)),
                  box(
                    "colr",
                    text("nclx"),
                    u16(
                      code[colour.primaries] || 1,
                      code[colour.transfer] || 1,
                      code[colour.matrix] || 1,
                    ),
                    Uint8Array.of(colour.fullRange ? 128 : 0),
                  ),
                ),
              ),
              box("stts", u32(0, 1, frames, unit)),
              box(
                "stss",
                u32(0, samples.filter((s) => s.key).length),
                u32(...samples.flatMap((s, i) => (s.key ? [i + 1] : []))),
              ),
              box("stsc", u32(0, 1, 1, frames, 1)),
              box(
                "stsz",
                u32(0, 0, frames),
                u32(...samples.map((s) => s.bytes.length)),
              ),
              box("stco", u32(0, 1, offset)),
            ),
          ),
        ),
      ),
    );
  const head = box("ftyp", text("isom"), u32(512), text("isomiso2avc1mp41"));
  const offset = head.length + index(0).length + 8;
  const file = new Blob([
    head,
    index(offset),
    box("mdat", ...samples.map((s) => s.bytes)),
  ]);
  const url = await new Promise((done) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result);
    reader.readAsDataURL(file);
  });
  return { seconds: frames / FPS, data: url.slice(url.indexOf(",") + 1) };
}
