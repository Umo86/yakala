import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Building2, Plus, Rocket } from "lucide-react";
import { db, problem } from "./account";
import { useOptions } from "./options";
import { pounds, useMoment } from "./reservations";
import type { Shop } from "../lib/market";
import type { Deal } from "../lib/catalog";

/** Every location of one business side by side, and a short form to add another. */
export function Branches({
  shop,
  open: choose,
}: {
  shop: Shop;
  open: (id: string) => void;
}) {
  const t = useTranslations(),
    { isFood } = useOptions(),
    [open, setOpen] = useState(false),
    [data, setData] = useState<any>(null),
    [adding, setAdding] = useState(false),
    [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false),
    [error, setError] = useState("");
  const load = useCallback(async () => {
    const { data, error } = await db!.rpc("shop_branches", { shop: shop.id });
    if (error) setError(problem(error));
    else setData(data);
  }, [shop.id]);
  useEffect(() => {
    if (open) load();
  }, [open, load]);
  async function add(form: HTMLFormElement) {
    const v = (k: string) =>
      String(new FormData(form).get(k) || "")
        .trim()
        .replace(/\s+/g, " ");
    setBusy(true);
    setError("");
    const { error } = await db!.rpc("apply_business", {
      branch: shop.id,
      details: {
        name: v("name"),
        address: v("address"),
        postcode: v("postcode").toUpperCase(),
        phone: v("phone").replace(/[\s()-]/g, ""),
        hours: v("hours"),
        category: shop.category,
        logo: shop.logo || null,
        registered: v("registered") === "on",
      },
    });
    setBusy(false);
    if (error) return setError(problem(error));
    setAdding(false);
    setSent(true);
    load();
  }
  return (
    <details
      className="profileEditor"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <Building2 />
        {t("branches")}
      </summary>
      <div className="shop">
        <p>{t("branchesHint")}</p>
        {!data && !error && <p role="status">{t("busy")}</p>}
        {data?.rows.map((b: any) => (
          <div className="branchRow" key={b.id}>
            <div className="row">
              <strong>{b.name}</strong>
              <span
                className={
                  "badge " +
                  (b.status !== "approved"
                    ? b.status
                    : b.live
                      ? ""
                      : "st_cancelled")
                }
              >
                {t(
                  b.status !== "approved"
                    ? b.status
                    : b.live
                      ? "isLive"
                      : "notLive",
                )}
              </span>
            </div>
            <p>
              {b.address}, {b.postcode}
            </p>
            {b.reason && <p className="notice">{b.reason}</p>}
            {b.status === "approved" && (
              <p>
                {t("branchNumbers", {
                  deals: b.deals,
                  n: b.collected,
                  takings: pounds(b.revenue),
                })}
              </p>
            )}
            {b.status === "approved" && !b.main && (
              <button className="link" onClick={() => choose(b.id)}>
                {t("manage")}
              </button>
            )}
          </div>
        ))}
        {sent && (
          <p role="status" className="notice">
            {t("branchSent")}
          </p>
        )}
        {data &&
          !adding &&
          (data.used < data.allowed ? (
            <button
              className="primary"
              onClick={() => {
                setSent(false);
                setAdding(true);
              }}
            >
              <Plus />
              {t("addBranch")}
            </button>
          ) : (
            <p>{t("branch_limit")}</p>
          ))}
        {adding && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              add(e.currentTarget);
            }}
          >
            <label>
              {t("branchName")}
              <input
                name="name"
                required
                minLength={2}
                maxLength={90}
                defaultValue={shop.name}
              />
            </label>
            <label>
              {t("address")}
              <input name="address" required minLength={5} maxLength={180} />
            </label>
            <label>
              {t("postcode")}
              <input
                name="postcode"
                required
                maxLength={10}
                pattern="[A-Za-z]{1,2}[0-9][A-Za-z0-9]? ?[0-9][A-Za-z]{2}"
              />
            </label>
            <label>
              {t("phone")}
              <input
                name="phone"
                type="tel"
                required
                maxLength={24}
                pattern="(\+44|0)[0-9 ]{9,14}"
              />
            </label>
            <label>
              {t("hours")}
              <textarea
                name="hours"
                required
                minLength={3}
                maxLength={350}
                defaultValue={shop.hours}
              />
            </label>
            {isFood(shop.category) && (
              <label className="switch">
                <input type="checkbox" name="registered" required />
                {t("branchRegistered")}
              </label>
            )}
            <div className="row">
              <button className="primary" disabled={busy}>
                {t(busy ? "busy" : "submit")}
              </button>
              <button type="button" onClick={() => setAdding(false)}>
                {t("cancel")}
              </button>
            </div>
          </form>
        )}
        {error && <p role="alert">{t(error)}</p>}
      </div>
    </details>
  );
}
/** Pays to lift one deal. The price is shown first, and Stripe takes the payment. */
export function Boost({ d }: { d: Deal }) {
  const t = useTranslations(),
    { boost, price } = useOptions(),
    moment = useMoment(),
    [sure, setSure] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (d.boosted! > Date.now())
    return (
      <p>
        <span className="badge">
          {t("boostedUntil", { time: moment(Math.min(d.boosted!, d.end)) })}
        </span>
      </p>
    );
  if (d.opens! > Date.now() || (!d.offer && !d.stock)) return null;
  const words = { price: price(boost.pence), hours: boost.hours };
  return (
    <div className="boost">
      {!sure ? (
        <button onClick={() => setSure(true)}>
          <Rocket />
          {t("boostDeal")}
        </button>
      ) : (
        <>
          <p>{t("boostHint", words)}</p>
          <div className="row">
            <button
              className="primary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                const { data, error } = await db!.rpc("boost", {
                  target: d.id,
                });
                if (!error) return location.assign(data.url);
                setBusy(false);
                setError(problem(error));
              }}
            >
              {t(busy ? "busy" : "boostPay", words)}
            </button>
            <button onClick={() => setSure(false)}>{t("cancel")}</button>
          </div>
        </>
      )}
      {error && <p role="alert">{t(error)}</p>}
    </div>
  );
}
