import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, Plus, Settings2 } from "lucide-react";
import { categories } from "../lib/business";
import { Deal } from "../lib/catalog";
import { EditShop } from "./vendors";
import { db, problem } from "./account";
import Counter from "./counter";
import {
  shops,
  Shop,
  photoData,
  convert,
  getDemo,
  putDemo,
  centres,
  instant,
  london,
  diet,
  lookup,
} from "../lib/market";
export default function Post({
  rows,
  back,
  refresh,
  view,
  mode,
}: {
  rows: Deal[];
  back: () => void;
  refresh: () => Promise<void>;
  view: (d: Deal) => void;
  mode: string;
}) {
  const [stores, S] = useState<Shop[]>([]),
    [id, I] = useState(""),
    [edit, E] = useState<Deal | null | undefined>(),
    [end, H] = useState(""),
    [err, F] = useState(false),
    [loading, B] = useState(true),
    t = useTranslations();
  useEffect(() => {
    let live = true;
    shops()
      .then((list) => {
        if (live) {
          S(list);
          I(list[0]?.id || "");
        }
      })
      .catch(() => F(true))
      .finally(() => B(false));
    return () => {
      live = false;
    };
  }, []);
  const shop = stores.find((s) => s.id === id);
  const [own, setOwn] = useState<Deal[]>([]);
  const loadOwn = useCallback(async () => {
    if (!db || !shop) return;
    const { data } = await db.rpc("shop_deals", { shop: shop.id });
    if (data) setOwn(data.map((r: any) => convert(r.deal, shop)));
  }, [shop]);
  useEffect(() => {
    setOwn([]);
    loadOwn();
  }, [loadOwn]);
  // The public list hides sold-out deals, but the shop still needs them.
  const posts = db
    ? own
    : rows.filter((d) => d.shopId === id && typeof d.id === "string");
  const reload = async () => {
    await refresh();
    await loadOwn();
  };
  async function finish(d: Deal) {
    if (end !== d.id) {
      H(String(d.id));
      return;
    }
    try {
      if (db) {
        const { error } = await db.rpc("end_deal", { target: d.id });
        if (error) throw error;
      } else putDemo(getDemo().filter((x) => x.id !== d.id));
      await reload();
      H("");
    } catch {
      F(true);
    }
  }
  return (
    <div className="business">
      <button onClick={back}>
        <ArrowLeft />
        {t("back")}
      </button>
      <h1>{t(edit === undefined ? "manage" : edit ? "edit" : "post")}</h1>
      {!db && <p className="notice">{t("demoShop")}</p>}
      {err ? (
        <p role="alert">{t("failed")}</p>
      ) : !shop ? (
        <p>{t(loading ? "busy" : "noShop")}</p>
      ) : (
        <>
          {edit === undefined ? (
            <>
              <div className="businessTitle">
                <select
                  aria-label={t("chooseShop")}
                  value={id}
                  onChange={(e) => I(e.target.value)}
                >
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button
                  disabled={shop.enabled === false}
                  className="primary"
                  onClick={() => E(null)}
                >
                  <Plus />
                  {t("post")}
                </button>
              </div>
              {db && (
                <Counter
                  key={"counter-" + shop.id}
                  shop={shop.id}
                  changed={reload}
                />
              )}
              {shop.suspended && (
                <p role="alert">
                  {t("shopSuspended")} {shop.suspended}
                </p>
              )}
              {db && shop.role === "owner" && (
                <details className="profileEditor">
                  <summary>
                    <Settings2 />
                    {t("features")}
                  </summary>
                  <div className="shop">
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={!!shop.tell}
                        onChange={async (e) => {
                          const on = e.target.checked;
                          const { error } = await db!.rpc("tell_followers", {
                            shop: shop.id,
                            on,
                          });
                          if (error) return F(true);
                          S(
                            stores.map((x) =>
                              x.id === shop.id ? { ...x, tell: on } : x,
                            ),
                          );
                        }}
                      />
                      {t("tellFollowers")}
                    </label>
                    <p>{t("tellHint")}</p>
                    <p>{t("followerCount", { n: shop.followers || 0 })}</p>
                  </div>
                </details>
              )}
              {(!db || shop.role === "owner") && (
                <EditShop
                  key={"profile-" + shop.id}
                  shop={shop}
                  refresh={refresh}
                />
              )}
              {shop.role === "owner" && (
                <div className="notice">
                  <strong>
                    {t("bill")} · {t("trial")}
                  </strong>
                  {shop.customer && shop.trial_end! > Date.now() && (
                    <p>
                      {t("freeUntil", {
                        date: new Date(shop.trial_end!).toLocaleString(
                          "en-GB",
                          { timeZone: "Europe/London" },
                        ),
                      })}
                    </p>
                  )}
                  {shop.free_until! > Date.now() && (
                    <p>
                      {t("freeTo", {
                        date: new Date(shop.free_until!).toLocaleDateString(
                          "en-GB",
                          { timeZone: "UTC" },
                        ),
                      })}
                    </p>
                  )}
                  {!shop.customer && !shop.trial_end && <p>{t("intro")}</p>}
                  {!shop.customer && !!shop.trial_end ? (
                    <p>{t("endedPlan")}</p>
                  ) : (
                    <button
                      className="wide"
                      onClick={async () => {
                        const { data, error } = await db!.rpc("billing", {
                          shop: id,
                        });
                        if (error) F(true);
                        else location.assign(data.url);
                      }}
                    >
                      {t(shop.customer ? "portal" : "checkout")}
                    </button>
                  )}
                </div>
              )}
              {!posts.length && <p>{t("emptyDeals")}</p>}
              {posts.map((d) => (
                <article className="shop" key={d.id}>
                  <div className="row">
                    <img width={96} src={d.photo} alt="" />
                    <div>
                      <h2>{d.title}</h2>
                      <p>
                        {d.time} · £{d.price.toFixed(2)} ·{" "}
                        {d.offer ? t("offers") : t("left", { n: d.stock })}
                      </p>
                    </div>
                  </div>
                  <div className="row">
                    <button onClick={() => view(d)}>{t("openDetail")}</button>
                    <button className="primary" onClick={() => E(d)}>
                      {t("edit")}
                    </button>
                    <button className="danger" onClick={() => finish(d)}>
                      {t(end === d.id ? "confirmEnd" : "finish")}
                    </button>
                  </div>
                </article>
              ))}
            </>
          ) : (
            <Editor
              shop={shop}
              current={edit}
              cancel={() => E(undefined)}
              done={async () => {
                await reload();
                E(undefined);
              }}
            />
          )}
        </>
      )}
    </div>
  );
}
function Editor({
  shop,
  current: d,
  cancel,
  done,
}: {
  shop: Shop;
  current: Deal | null;
  cancel: () => void;
  done: () => Promise<void>;
}) {
  const t = useTranslations(),
    [photo, P] = useState(d?.photo || (!db ? "/0.webp" : "")),
    [busy, B] = useState(false),
    [error, F] = useState(""),
    [offer, O] = useState(!!d?.offer),
    [cat, C] = useState(d?.category || "bakery");
  const [start] = useState(london()),
    [end] = useState(london(new Date(Date.now() + 7200000)));
  async function save(form: HTMLFormElement) {
    const data = new FormData(form),
      v = (k: string) => String(data.get(k) || "").trim();
    B(true);
    F("");
    try {
      const starts = instant(v("starts")),
        ends = instant(v("ends")),
        price = Math.round(+v("price") * 100),
        original = Math.round(+v("original") * 100);
      if (
        price >= original ||
        price < 1 ||
        ends <= starts ||
        Date.parse(ends) <= Date.now() ||
        v("title").length < 2 ||
        (v("use_by") && v("ends") > v("use_by") + "T23:59") ||
        (food && !v("allergens"))
      )
        throw Error("invalidDeal");
      if (!photo) throw Error("imageError");
      const coords = db
        ? await lookup(shop.postcode).catch(() => {
            throw Error("locError");
          })
        : centres[
            shop.postcode.includes("N22")
              ? 1
              : shop.postcode.includes("E8")
                ? 2
                : 0
          ];
      const details = {
        title: v("title"),
        price,
        original,
        category: cat,
        stock: offer ? null : +v("stock"),
        minutes: offer ? 60 : +v("minutes"),
        starts,
        ends,
        tags: data.getAll("diet"),
        description: v("description"),
        allergens: v("allergens"),
        use_by: v("use_by") || null,
        best_before: v("best_before") || null,
        photo,
        ...coords,
      };
      if (db) {
        const { error } = await db.rpc("publish_deal", {
          shop: shop.id,
          details,
          target: d?.id || null,
          seen: d?.stock,
        });
        if (error) throw error;
      } else
        putDemo([
          convert({ ...details, id: d?.id || crypto.randomUUID() }, shop),
          ...getDemo().filter((r) => r.id !== d?.id),
        ]);
      await done();
    } catch (e: any) {
      F(
        ["locError", "imageError", "invalidDeal"].includes(e.message)
          ? e.message
          : problem(e),
      );
    } finally {
      B(false);
    }
  }
  const food = ["bakery", "food", "grocery"].includes(cat);
  return (
    <form
      className="shop editor"
      onSubmit={(e) => {
        e.preventDefault();
        save(e.currentTarget);
      }}
    >
      <h2>{shop.name}</h2>
      <p>
        {shop.address} · {shop.postcode}
      </p>
      <fieldset disabled={busy}>
        <label>
          {t("dealType")}
          <select
            disabled={!!d}
            value={offer ? "offer" : "stock"}
            onChange={(e) => O(e.target.value === "offer")}
          >
            <option value="stock">{t("last")}</option>
            <option value="offer">{t("offers")}</option>
          </select>
        </label>
        <label>
          {t("category")}
          <select value={cat} onChange={(e) => C(e.target.value)}>
            {categories.map((k) => (
              <option key={k} value={k}>
                {t(k)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("title")}
          <input
            name="title"
            required
            maxLength={100}
            defaultValue={d?.title || ""}
          />
        </label>
        <label>
          {t("image")}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              B(true);
              F("");
              try {
                P(await photoData(file));
              } catch {
                P("");
                F("imageError");
              } finally {
                B(false);
              }
            }}
          />
        </label>
        {!db && (
          <>
            <p>{t("pickPhoto")}</p>
            <div className="photoStrip">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <button
                  type="button"
                  key={i}
                  aria-pressed={photo === "/" + i + ".webp"}
                  onClick={() => P("/" + i + ".webp")}
                >
                  <img src={"/" + i + ".webp"} alt={t("item" + i)} />
                </button>
              ))}
            </div>
          </>
        )}
        {photo && (
          <img className="productPreview" src={photo} alt={t("image")} />
        )}
        <div className="pair">
          {["original", "discounted"].map((k, i) => (
            <label key={k}>
              {t(k)}
              <input
                name={i ? "price" : "original"}
                type="number"
                min=".01"
                max="10000"
                required
                step=".01"
                defaultValue={i ? d?.price : d?.old}
              />
            </label>
          ))}
        </div>
        {!offer && (
          <div className="pair">
            <label>
              {t("quantity")}
              <input
                name="stock"
                type="number"
                min="1"
                max="9999"
                required
                defaultValue={d?.stock || 1}
              />
            </label>
            <label>
              {t("window")}
              <input
                name="minutes"
                type="number"
                min="1"
                max="1440"
                required
                defaultValue={d?.minutes || 60}
              />
            </label>
          </div>
        )}
        <p>{t("dateNote")}</p>
        <div className="pair">
          <label>
            {t("from")}
            <input
              name="starts"
              type="datetime-local"
              required
              defaultValue={d ? london(new Date(d.starts!)) : start}
            />
          </label>
          <label>
            {t("until")}
            <input
              name="ends"
              type="datetime-local"
              required
              defaultValue={d ? london(new Date(d.ends!)) : end}
            />
          </label>
        </div>
        <label>
          {t("description")}
          <textarea
            name="description"
            maxLength={600}
            defaultValue={d?.description}
          />
        </label>
        {food && (
          <>
            <label>
              {t("allergens")}
              <input
                name="allergens"
                maxLength={240}
                required
                defaultValue={d?.allergens}
              />
            </label>
            <div className="row">
              {diet.map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    name="diet"
                    value={k}
                    defaultChecked={d?.tags?.includes(k)}
                  />
                  {t(k)}
                </label>
              ))}
            </div>
            <div className="pair">
              <label>
                {t("useBy")}
                <input
                  name="use_by"
                  type="date"
                  defaultValue={d?.use_by || ""}
                />
              </label>
              <label>
                {t("bestBefore")}
                <input
                  name="best_before"
                  type="date"
                  defaultValue={d?.best_before || ""}
                />
              </label>
            </div>
          </>
        )}
        {error && <p role="alert">{t(error)}</p>}
        <div className="row">
          <button className="primary">
            {t(busy ? "busy" : d ? "update" : "publish")}
          </button>
          <button type="button" onClick={cancel}>
            {t("cancel")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
