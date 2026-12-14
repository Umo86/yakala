import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft, Plus, Sparkles } from "lucide-react";
import { useOptions } from "./options";
import { PlanPicker } from "./plans";
import { Boost, Branches } from "./branches";
import { Deal } from "../lib/catalog";
import { EditShop } from "./editshop";
import { db, problem } from "./account";
import Counter from "./counter";
import { Features, Sales, Staff, Templates } from "./tools";
import { useMoment } from "./reservations";
import { ReviewDesk } from "./perks";
import { MostWanted, ShareBadge } from "./daily";
import { useWhen } from "./offers";
import { offerDetails, OfferFields } from "./offerform";
import { InviteShop, MonthReport, PostAgain } from "./growth";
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
  first,
  report,
}: {
  first: string;
  report: boolean;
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
    [draft, setDraft] = useState<Deal | null>(null),
    [kept, setKept] = useState(0),
    [keptNote, setKeptNote] = useState({ id: "", text: "" }),
    { plans, cost } = useOptions(),
    [plan, setPlan] = useState(""),
    [billError, setBillError] = useState(""),
    moment = useMoment(),
    when = useWhen(),
    t = useTranslations();
  useEffect(() => {
    let live = true;
    shops()
      .then((list) => {
        if (live) {
          S(list);
          I((list.find((s) => s.id === first) || list[0])?.id || "");
        }
      })
      .catch(() => F(true))
      .finally(() => B(false));
    return () => {
      live = false;
    };
  }, []);
  const shop = stores.find((s) => s.id === id);
  const chosen = plans.find((p) => p.id === plan) || plans[0];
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
  /** Opens the form filled in from an earlier deal, starting now. */
  function adapt(r: any) {
    const now = Date.now(),
      // Last-chance stock posted again should not stay up for days.
      length = r.stock === null ? r.length : Math.min(r.length, 720);
    setDraft(
      convert(
        {
          ...r,
          starts: new Date(now).toISOString(),
          ends: new Date(now + length * 60000).toISOString(),
        },
        shop!,
      ),
    );
    E(null);
    window.scrollTo(0, 0);
  }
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
                      {stores.filter((x) => x.name === s.name).length > 1 &&
                        " · " + s.postcode}
                    </option>
                  ))}
                </select>
                <button
                  disabled={shop.enabled === false}
                  className="primary"
                  onClick={() => {
                    setDraft(null);
                    E(null);
                  }}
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
              {db && (
                <PostAgain
                  key={"again-" + shop.id}
                  shop={shop}
                  count={own}
                  pick={adapt}
                />
              )}
              {db && shop.features?.includes("templates") && (
                <Templates
                  key={"templates-" + shop.id}
                  shop={shop}
                  count={kept}
                  posted={reload}
                  adapt={adapt}
                />
              )}
              {db && <MostWanted key={"wanted-" + shop.id} shop={shop} />}
              {db && <ReviewDesk key={"reviews-" + shop.id} shop={shop} />}
              {db && shop.role === "owner" && (
                <>
                  <Sales key={"sales-" + shop.id} shop={shop} />
                  <MonthReport
                    key={"month-" + shop.id}
                    shop={shop}
                    opened={report}
                  />
                  {shop.rescued! >= 1000 && (
                    <ShareBadge
                      key={"badge-" + shop.id}
                      grams={shop.rescued!}
                      shop={shop.name}
                    />
                  )}
                  {!shop.parent && (
                    <InviteShop key={"invite-" + shop.id} shop={shop} />
                  )}
                  {!shop.parent && (
                    <Branches
                      key={"branches-" + shop.id}
                      shop={shop}
                      open={(branch) => {
                        I(branch);
                        window.scrollTo(0, 0);
                      }}
                    />
                  )}
                  <Staff key={"staff-" + shop.id} shop={shop} />
                  <Features
                    key={"features-" + shop.id}
                    shop={shop}
                    change={(more) =>
                      S((list) =>
                        list.map((x) =>
                          x.id === shop.id ? { ...x, ...more } : x,
                        ),
                      )
                    }
                  />
                </>
              )}
              {(!db || shop.role === "owner") && (
                <EditShop
                  key={"profile-" + shop.id}
                  shop={shop}
                  refresh={refresh}
                />
              )}
              {shop.role === "owner" && shop.parent && (
                <p className="notice">
                  {t(shop.enabled ? "branchCovered" : "branchWaiting", {
                    shop: shop.main_shop!,
                  })}
                </p>
              )}
              {shop.role === "owner" && !shop.parent && (
                <div className="notice">
                  <strong>
                    {t("bill")}
                    {!shop.customer && " · " + t("trial", cost(chosen))}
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
                  {!shop.customer && !shop.trial_end && (
                    <>
                      <p>{t("intro", cost(chosen))}</p>
                      <PlanPicker value={chosen.id} set={setPlan} />
                    </>
                  )}
                  {!shop.customer && !!shop.trial_end ? (
                    <p>
                      {shop.enabled
                        ? t("trialTo", {
                            date: new Date(shop.trial_end!).toLocaleDateString(
                              "en-GB",
                              { timeZone: "Europe/London" },
                            ),
                          })
                        : t("endedPlan")}
                    </p>
                  ) : (
                    <button
                      className="wide"
                      onClick={async () => {
                        const { data, error } = await db!.rpc("billing", {
                          shop: id,
                          plan: shop.customer ? undefined : chosen.id,
                        });
                        if (error) setBillError(problem(error));
                        else location.assign(data.url);
                      }}
                    >
                      {t(shop.customer ? "portal" : "checkout")}
                    </button>
                  )}
                  {billError && <p role="alert">{t(billError)}</p>}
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
                        {when(d)} · £{d.price.toFixed(2)} ·{" "}
                        {d.offer ? t("offers") : t("left", { n: d.stock })}
                        {!!(d.limit || d.cap) &&
                          " · " + t("usedTimes", { n: d.used || 0 })}
                      </p>
                      {d.opens! > Date.now() && (
                        <p>
                          <span className="badge pending">
                            {t("opensAt", { time: moment(d.opens!) })}
                          </span>
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="row">
                    <button onClick={() => view(d)}>{t("openDetail")}</button>
                    <button className="primary" onClick={() => E(d)}>
                      {t("edit")}
                    </button>
                    {shop.features?.includes("templates") && (
                      <button
                        onClick={async () => {
                          const { error } = await db!.rpc("save_template", {
                            shop: shop.id,
                            target: d.id,
                          });
                          setKeptNote({
                            id: String(d.id),
                            text: error ? problem(error) : "save_template_ok",
                          });
                          setKept(kept + 1);
                        }}
                      >
                        {t("saveTemplate")}
                      </button>
                    )}
                    <button className="danger" onClick={() => finish(d)}>
                      {t(end === d.id ? "confirmEnd" : "finish")}
                    </button>
                  </div>
                  {db &&
                    shop.role === "owner" &&
                    shop.enabled &&
                    (shop.features?.includes("boosts") || !!d.boosted) && (
                      <Boost d={d} />
                    )}
                  {keptNote.id === d.id && (
                    <p role="status">{t(keptNote.text)}</p>
                  )}
                </article>
              ))}
            </>
          ) : (
            <Editor
              shop={shop}
              current={edit}
              draft={draft}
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
/** Suggests a title and description. The owner can change or undo them before publishing. */
function Writer({ shop, photo }: { shop: string; photo: string }) {
  const t = useTranslations(),
    lang = useLocale(),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState(""),
    [before, setBefore] = useState<string[]>();
  const fields = (button: HTMLButtonElement) =>
    ["title", "description"].map(
      (k) => button.form!.elements.namedItem(k) as HTMLInputElement,
    );
  return (
    <div className="extra">
      <div className="row">
        <button
          type="button"
          className="period"
          disabled={busy}
          onClick={async (e) => {
            const [title, description] = fields(e.currentTarget);
            setBusy(true);
            setNote("");
            const { data, error } = await db!.rpc("draft", {
              shop,
              lang,
              title: title.value,
              description: description.value,
              // A photo that is already on the server is not sent again.
              photo: photo.startsWith("data:") ? photo : "",
            });
            setBusy(false);
            if (error || data.unsure)
              return setNote(error ? problem(error) : "draftUnsure");
            setBefore([title.value, description.value]);
            title.value = data.title;
            if (data.description) description.value = data.description;
            description.closest("details")!.open = true;
            setNote("draftCheck");
          }}
        >
          <Sparkles />
          {t(busy ? "busy" : "draftButton")}
        </button>
        {before && !busy && (
          <button
            type="button"
            onClick={(e) => {
              fields(e.currentTarget).forEach((f, i) => (f.value = before[i]));
              setBefore(undefined);
              setNote("");
            }}
          >
            {t("draftUndo")}
          </button>
        )}
      </div>
      <p role="status">{t(note || "draftHint")}</p>
    </div>
  );
}
function Editor({
  shop,
  current,
  draft,
  cancel,
  done,
}: {
  shop: Shop;
  current: Deal | null;
  draft: Deal | null;
  cancel: () => void;
  done: () => Promise<void>;
}) {
  // A template fills in the form, but is posted as a new deal.
  const d = current || draft;
  const can = (name: string, had?: unknown) =>
    !!had || !!shop.features?.includes(name);
  const waiting = !!current && current.opens! > Date.now();
  const t = useTranslations(),
    { pick, category, writer } = useOptions(),
    [bag, setBag] = useState(!!d?.bag && can("bags", current?.bag)),
    [drop, setDrop] = useState(!!d?.drop && can("drops", current?.drop)),
    [flash, setFlash] = useState(!!d?.flash && can("flash", current?.flash)),
    [later, setLater] = useState(waiting),
    [photo, P] = useState(d?.photo || (!db ? "/0.webp" : "")),
    [busy, B] = useState(false),
    [error, F] = useState(""),
    [offer, O] = useState(!!d?.offer),
    [cat, C] = useState(
      d?.category ||
        (pick(shop.category).includes(shop.category || "")
          ? shop.category!
          : "bakery"),
    ),
    // Everything in here already has a sensible answer.
    [more, setMore] = useState(!!current);
  const [start] = useState(london()),
    [end] = useState(london(new Date(Date.now() + 7200000)));
  async function save(form: HTMLFormElement) {
    const data = new FormData(form),
      v = (k: string) => String(data.get(k) || "").trim();
    B(true);
    F("");
    try {
      // A new flash deal starts when it is posted and runs for the chosen time.
      const quick = !offer && flash && !current,
        starts = !quick
          ? instant(v("starts"))
          : later
            ? instant(v("opens"))
            : new Date().toISOString(),
        ends = quick
          ? new Date(Date.parse(starts) + +v("length") * 60000).toISOString()
          : instant(v("ends")),
        price = Math.round(+v("price") * 100),
        original = Math.round(+v("original") * 100);
      if (
        price >= original ||
        price < 1 ||
        ends <= starts ||
        Date.parse(ends) <= Date.now() ||
        v("title").length < 2 ||
        (v("use_by") && london(new Date(ends)) > v("use_by") + "T23:59") ||
        (food && !v("allergens"))
      )
        throw Error("invalidDeal");
      if (!photo) throw Error("imageError");
      const coords = db
        ? shop.spot ||
          (await lookup(shop.postcode).catch(() => {
            throw Error("locError");
          }))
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
        bag: !offer && bag,
        flash: !offer && flash,
        ...(offer ? offerDetails(data) : {}),
        serve: food ? v("serve") || null : null,
        drop:
          !offer && drop && !flash
            ? { floor: Math.round(+v("floor") * 100), hours: +v("hours") }
            : null,
        grams:
          food && !offer && +v("weight")
            ? Math.round(+v("weight") * 1000)
            : null,
      };
      if (details.drop && details.drop.floor >= price) throw Error("badFloor");
      if (db) {
        const { error } = await db.rpc("publish_deal", {
          shop: shop.id,
          details,
          target: current?.id || null,
          seen: current?.stock,
          confirmed: data.get("confirmed") === "on",
          opens: later ? instant(v("opens")) : null,
        });
        if (error) throw error;
      } else
        putDemo([
          convert({ ...details, id: current?.id || crypto.randomUUID() }, shop),
          ...getDemo().filter((r) => r.id !== current?.id),
        ]);
      await done();
    } catch (e: any) {
      F(
        [
          "locError",
          "imageError",
          "invalidDeal",
          "badFloor",
          "badDays",
        ].includes(e.message)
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
      onInvalidCapture={(e) => {
        if ((e.target as Element).closest(".moreOptions")) setMore(true);
      }}
    >
      <h2>{shop.name}</h2>
      <p>
        {shop.address} · {shop.postcode}
      </p>
      <fieldset disabled={busy}>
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
        {writer && <Writer shop={shop.id} photo={photo} />}
        <label>
          {t("title")}
          <input
            name="title"
            required
            maxLength={100}
            defaultValue={d?.title || ""}
          />
        </label>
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
                defaultValue={i ? (d?.base ?? d?.price) : d?.old}
              />
            </label>
          ))}
        </div>
        <div className="row chips">
          {[30, 50, 70].map((n) => (
            <button
              type="button"
              className="period"
              key={n}
              aria-label={t("takeOff", { n })}
              onClick={(e) => {
                const box = e.currentTarget.form!.elements,
                  was = box.namedItem("original") as HTMLInputElement,
                  now = box.namedItem("price") as HTMLInputElement;
                if (+was.value > 0)
                  now.value = (
                    Math.round(+was.value * (100 - n)) / 100
                  ).toFixed(2);
                else was.focus();
              }}
            >
              −{n}%
            </button>
          ))}
        </div>
        {!offer && (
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
        )}
        {food && (
          <label>
            {t("allergens")}
            <input
              name="allergens"
              maxLength={240}
              required
              defaultValue={d?.allergens}
            />
          </label>
        )}
        {!offer && (current ? current.flash : can("flash")) && (
          <div className="extra">
            <label className="switch">
              <input
                type="checkbox"
                checked={flash}
                disabled={!!current}
                onChange={(e) => setFlash(e.target.checked)}
              />
              {t("flash")}
            </label>
            {flash && !current && (
              <label>
                {t("flashLength")}
                <select name="length" defaultValue="60">
                  {[30, 60, 120, 180].map((n) => (
                    <option key={n} value={n}>
                      {t("flashFor", { n })}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {flash && <p>{t(current ? "flash_end" : "flashHint")}</p>}
          </div>
        )}
        {(offer || !flash || !!current) && (
          <>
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
          </>
        )}
        {food && (
          <>
            {(d as any)?.dated && !current && (
              <p className="notice">{t("needs_date")}</p>
            )}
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
        <details
          className="moreOptions"
          open={more}
          onToggle={(e) => setMore(e.currentTarget.open)}
        >
          <summary>{t("moreOptions")}</summary>
          <label>
            {t("dealType")}
            <select
              disabled={!!current}
              value={offer ? "offer" : "stock"}
              onChange={(e) => O(e.target.value === "offer")}
            >
              <option value="stock">{t("last")}</option>
              <option value="offer">{t("offers")}</option>
            </select>
          </label>
          {offer && <OfferFields d={d || null} />}
          <label>
            {t("category")}
            <select value={cat} onChange={(e) => C(e.target.value)}>
              {pick(cat).map((k) => (
                <option key={k} value={k}>
                  {category(k)}
                </option>
              ))}
            </select>
          </label>
          {!offer && (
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
          )}
          {!offer && can("bags", current?.bag) && (
            <div className="extra">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={bag}
                  onChange={(e) => setBag(e.target.checked)}
                />
                {t("f_bags")}
              </label>
              {bag && <p>{t("bagHint")}</p>}
            </div>
          )}
          {!offer && !flash && can("drops", current?.drop) && (
            <div className="extra">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={drop}
                  onChange={(e) => setDrop(e.target.checked)}
                />
                {t("f_drops")}
              </label>
              {drop && (
                <>
                  <div className="pair">
                    <label>
                      {t("floor")}
                      <input
                        name="floor"
                        type="number"
                        min=".01"
                        max="10000"
                        step=".01"
                        required
                        defaultValue={d?.drop ? d.drop.floor / 100 : ""}
                      />
                    </label>
                    <label>
                      {t("dropHours")}
                      <input
                        name="hours"
                        type="number"
                        min="1"
                        max="12"
                        required
                        defaultValue={d?.drop?.hours || 2}
                      />
                    </label>
                  </div>
                  <p>{t("dropHint")}</p>
                </>
              )}
            </div>
          )}
          {(current ? waiting : can("schedule")) && (
            <div className="extra">
              <label className="switch">
                <input
                  type="checkbox"
                  checked={later}
                  onChange={(e) => setLater(e.target.checked)}
                />
                {t("publishLater")}
              </label>
              {later && (
                <label>
                  {t("publishAt")}
                  <input
                    name="opens"
                    type="datetime-local"
                    required
                    defaultValue={london(
                      new Date(
                        waiting ? current!.opens! : Date.now() + 3600000,
                      ),
                    )}
                  />
                </label>
              )}
            </div>
          )}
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
              <label>
                {t("serve")}
                <select name="serve" defaultValue={d?.serve || ""}>
                  <option value="">{t("serveNone")}</option>
                  {["takeaway", "dine_in", "both"].map((k) => (
                    <option key={k} value={k}>
                      {t(k)}
                    </option>
                  ))}
                </select>
              </label>
              {!offer && (
                <label>
                  {t("weight")}
                  <input
                    name="weight"
                    type="number"
                    min=".01"
                    max="50"
                    step=".01"
                    defaultValue={d?.grams ? d.grams / 1000 : ""}
                  />
                </label>
              )}
            </>
          )}
        </details>
        {food && (
          <>
            <label className="switch">
              <input type="checkbox" name="confirmed" required />
              {t("confirmDate")}
            </label>
            <p>{t("confirmHint")}</p>
          </>
        )}
        {error && <p role="alert">{t(error)}</p>}
        <div className="row">
          <button className="primary">
            {t(
              busy
                ? "busy"
                : current
                  ? "update"
                  : later
                    ? "schedule"
                    : "publish",
            )}
          </button>
          <button type="button" onClick={cancel}>
            {t("cancel")}
          </button>
        </div>
      </fieldset>
    </form>
  );
}
