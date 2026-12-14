import { db } from "../app/account";

// Codes in the link that brought someone here, kept until they can be used.
const FRIEND = "yakala-friend",
  INVITED = "yakala-shop-invite";
function keep(name: string, key: string) {
  const url = new URL(location.href),
    code = url.searchParams.get(name);
  if (code === null) return;
  if (/^[A-Z0-9]{8}$/i.test(code)) localStorage.setItem(key, code);
  url.searchParams.delete(name);
  history.replaceState(null, "", url.pathname + url.search + url.hash);
}
/** Remembers who sent this visitor, until they sign in. */
export const keepReferral = () => keep("ref", FRIEND);
/** Remembers which shop sent this owner here, until they apply. */
export const keepShopInvite = () => keep("shop", INVITED);
export const shopInvite = () => localStorage.getItem(INVITED);
export async function claimReferral() {
  const code = localStorage.getItem(FRIEND);
  if (!code) return;
  const { error } = await db!.rpc("claim_referral", { code });
  if (!error) localStorage.removeItem(FRIEND);
}
