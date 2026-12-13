// Prints a new VAPID_KEY. Changing it later switches off alerts on every phone.
const { privateKey } = await crypto.subtle.generateKey(
  { name: "ECDSA", namedCurve: "P-256" },
  true,
  ["sign", "verify"],
);
const { x, y, d } = await crypto.subtle.exportKey("jwk", privateKey);
console.log([x, y, d].join("."));
