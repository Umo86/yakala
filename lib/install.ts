import { centres } from "./catalog";
/** How this device can install the app. `null` means it can't, or already has. */
export type Way = "prompt" | "iphone" | null;
type Installer = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
type Boot = Window & {
  installer?: Installer | null;
  firstDeals?: Promise<any> | null;
};
export const boot = () => window as Boot;
/**
 * Runs before the app has loaded. The browser offers installing only once, and
 * may do so early. With `connected` it also asks for the deals straight away.
 */
export const bootScript = (connected: boolean) =>
  `addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.installer=e;dispatchEvent(new Event("installer"))});addEventListener("appinstalled",function(){window.installer=null;dispatchEvent(new Event("installer"))});` +
  (connected
    ? `window.firstDeals=fetch("/api/marketplace",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}).then(function(r){return r.ok?r.json():null}).catch(function(){return null});firstDeals.then(${earlyPicture});`
    : "");

/** Starts loading the main picture as well: a featured shop, or else the nearest. */
const earlyPicture = `function(rows){if(!rows||location.hash)return;var all=${JSON.stringify(centres)},c=all[+localStorage.area]||all[0],best,far=1/0;rows.forEach(function(r){var d=r.deal,m=Math.round(690*Math.hypot(c.lat-d.lat,(c.lng-d.lng)*Math.cos(c.lat*Math.PI/180)))-(r.featured?1e6:0);if(m<far){far=m;best=d}});if(best){var l=document.createElement("link");l.rel="preload";l.as="image";l.href=best.photo;l.fetchPriority="high";document.head.append(l)}}`;

const LATER = "yakala-install-later",
  VISITS = "yakala-visits";
/** Apps such as Instagram open links in their own browser, which can't install. */
const inside =
  /FBAN|FBAV|Instagram|Line\/|TikTok|musical_ly|BytedanceWebview|Twitter|Snapchat/;
export function way(): Way {
  const n = navigator as Navigator & { standalone?: boolean };
  if (n.standalone || matchMedia("(display-mode: standalone)").matches)
    return null;
  if (boot().installer) return "prompt";
  const apple =
    /iPhone|iPad/.test(n.userAgent) ||
    (/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1);
  return apple && !inside.test(n.userAgent) ? "iphone" : null;
}
export async function install() {
  const installer = boot().installer;
  if (!installer) return;
  await installer.prompt();
  const { outcome } = await installer.userChoice;
  // Each offer from the browser works once.
  boot().installer = null;
  if (outcome === "dismissed") later();
  window.dispatchEvent(new Event("installer"));
}
/** "Not now" is respected for two months. */
export const later = () => localStorage.setItem(LATER, String(Date.now()));
export const asked = () =>
  Date.now() - Number(localStorage.getItem(LATER)) < 60 * 86400000;
/** Counts visits, so the home page only offers it to people who came back. */
export function countVisit() {
  if (sessionStorage.getItem(VISITS)) return;
  sessionStorage.setItem(VISITS, "1");
  localStorage.setItem(
    VISITS,
    String(Number(localStorage.getItem(VISITS)) + 1),
  );
}
export const returning = () => Number(localStorage.getItem(VISITS)) > 1;
