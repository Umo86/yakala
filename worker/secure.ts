import { check } from "./store";
const bytes = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join(
    "",
  );
export const random = (size: number) =>
  hex(crypto.getRandomValues(new Uint8Array(size)));
export const digest = async (text: string) =>
  hex(await crypto.subtle.digest("SHA-256", bytes.encode(text)));
export async function sign(secret: string | undefined, text: string) {
  check(secret && secret.length >= 32, 503, "not_configured");
  const key = await crypto.subtle.importKey(
    "raw",
    bytes.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, bytes.encode(text)));
}
export function same(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
/** Unbiased random characters from an alphabet of up to 256 symbols. */
export function pick(alphabet: string, length: number) {
  const limit = 256 - (256 % alphabet.length);
  let out = "";
  while (out.length < length)
    for (const b of crypto.getRandomValues(new Uint8Array(length)))
      if (b < limit && out.length < length)
        out += alphabet[b % alphabet.length];
  return out;
}
