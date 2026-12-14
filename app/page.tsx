"use client";
import { useState, useEffect, useRef } from "react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import {
  MapPin,
  ChevronDown,
  Heart,
  Clock3,
  Compass,
  Ticket,
  Search,
  ArrowUpDown,
  X,
  Timer,
  Tags,
  UserRound,
  ChevronRight,
  Check,
  Store,
} from "lucide-react";
import en from "../messages/en.json";
import tr from "../messages/tr.json";
import { areas, catalog, Deal } from "../lib/catalog";
import { Flag } from "./flag";
import { Account, useAccount } from "./account";
import { db, problem } from "./account";
import { Toolbar, Locate, MapView } from "./discovery";
import {
  blank,
  centres,
  market,
  distances,
  Point,
  london,
  enrich,
  diet,
  district,
} from "../lib/market";
import { matches } from "../lib/market";
import Reservations, { forgetReservations, useMoment } from "./reservations";
import { ArrowRight, ArrowLeft } from "lucide-react";
import { Banner, Vendors, Storefront, directory } from "./vendors";
import { ShopReviews } from "./reviews";
import { screen } from "./lazy";
import { InstallCard } from "./install";
import { countVisit } from "../lib/install";
import { keepReferral, keepShopInvite } from "../lib/arrivals";
import { Bell } from "lucide-react";
import type { Start } from "./growth";
import { PaperLinks, papers } from "./papers";
import { ReportProblem } from "./safety";
import { Countdown, Share, Wishes } from "./daily";
import { Limits, OfferPass, Reach, useWhen } from "./offers";
import { inDeal } from "../lib/products";
import { loadOptions, useOptions } from "./options";
// Most visitors never open these, so they are not part of the first download.
const openPost = () => import("./post").then((m) => m.default),
  Post = screen(openPost),
  Business = screen(() => import("./business").then((m) => m.default)),
  Admin = screen(() => import("./admin").then((m) => m.default)),
  Dashboard = screen(() => import("./dashboard").then((m) => m.default)),
  Inbox = screen(() => import("./inbox").then((m) => m.default)),
  Legal = screen(() => import("./legal").then((m) => m.default)),
  Perks = screen(() => import("./perks").then((m) => m.Perks)),
  Privacy = screen(() => import("./perks").then((m) => m.Privacy)),
  Join = screen(() => import("./growth").then((m) => m.Join)),
  Unclaimed = screen(() => import("./growth").then((m) => m.Unclaimed)),
  Invitations = screen(() => import("./tools").then((m) => m.Invitations));
export default function Page() {
  const [lang, L] = useState("en");
  useEffect(() => {
    L(localStorage.lang === "tr" ? "tr" : "en");
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production")
      navigator.serviceWorker.register(db ? "/sw.js?app=1" : "/sw.js");
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <NextIntlClientProvider
      locale={lang}
      timeZone="Europe/London"
      messages={lang === "en" ? en : tr}
    >
      <Home
        lang={lang}
        change={() => L((localStorage.lang = lang === "en" ? "tr" : "en"))}
      />
    </NextIntlClientProvider>
  );
}
function Home({ lang, change }: { lang: string; change: () => void }) {
  const t = useTranslations(),
    when = useWhen(),
    moment = useMoment(),
    { isFood } = useOptions(),
    account = useAccount();
  const [area, A] = useState(0),
    [view, V] = useState("discover"),
    [offers, O] = useState(false),
    [sort, S] = useState("sort"),
    [query, Q] = useState(""),
    [favorites, F] = useState<(number | string)[]>([]),
    [modal, M] = useState(""),
    [detail, D] = useState<Deal>(catalog[0]),
    [role, R] = useState("");
  const [quantity, setQuantity] = useState(1),
    [booking, setBooking] = useState(false),
    [trouble, setTrouble] = useState(""),
    [resume, setResume] = useState(false),
    [failedSign, setFailedSign] = useState(false),
    [told, setTold] = useState("");
  const dialog = useRef<HTMLDialogElement>(null),
    main = useRef<HTMLElement>(null),
    panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    A(areas[Number(localStorage.area)] ? Number(localStorage.area) : 0);
    F(JSON.parse(localStorage.favorites || "[]"));
    countVisit();
    if (db) {
      keepReferral();
      keepShopInvite();
      loadOptions();
    }
    // Back from paying for a boost.
    const boost = new URLSearchParams(location.search).get("boost");
    if (boost) {
      history.replaceState(null, "", location.pathname + location.hash);
      if (boost === "paid") setTold("boostPaid");
    }
    if (new URLSearchParams(location.search).get("signin") === "failed") {
      history.replaceState(null, "", location.pathname + location.hash);
      setFailedSign(true);
      setTimeout(() => M("account"));
    }
  }, []);
  useEffect(() => {
    if (!modal) dialog.current?.close();
    // When one step replaces another, the button that was pressed is gone.
    else if (dialog.current?.open) {
      if (!panel.current?.contains(document.activeElement))
        panel.current?.focus();
    } else dialog.current?.showModal();
  }, [modal]);
  const [route, setRoute] = useState("");
  useEffect(() => {
    const sync = () => {
      const alerts = location.hash === "#alerts";
      if (alerts) history.replaceState(null, "", location.pathname);
      setRoute(location.hash);
      M("");
      R(alerts ? "inbox" : "");
      window.scrollTo(0, 0);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const shopRoute = route.startsWith("#shop/"),
    all = route === "#shops",
    paper = papers.find((k) => route === "#" + k),
    joining = route === "#business" || route.startsWith("#claim/");
  const screenKey = [role, route, view].join(),
    last = useRef("");
  useEffect(() => {
    // Keyboard and screen reader users start at the top of each new screen.
    if (last.current && last.current !== screenKey) {
      const on = document.activeElement;
      if (!(on?.matches("input,textarea,select") && main.current?.contains(on)))
        main.current?.focus({ preventScroll: true });
    }
    last.current = screenKey;
  }, [screenKey]);
  const works = account.assigned.some((r) => r !== "admin");
  useEffect(() => {
    // Shops post in a hurry, so their screen is fetched before they open it.
    if (works) openPost().catch(() => {});
  }, [works]);
  // The application an owner is about to fill in, kept while they sign in.
  const [starting, setStarting] = useState<Start | null>(null),
    [signFirst, setSignFirst] = useState(false),
    [desk, setDesk] = useState({ shop: "", report: false });
  const visit = (d: Deal) => {
    M("");
    R("");
    location.hash = "shop/" + d.shopId;
  };
  const [term, setTerm] = useState("");
  function go(page: string) {
    if (route) {
      history.pushState(null, "", location.pathname);
      setRoute("");
    }
    setTerm("");
    window.scrollTo(0, 0);

    R("");
    V(page);
    Q("");
    M("");
  }
  function toggle(id: number | string) {
    const next = favorites.includes(id)
      ? favorites.filter((i) => i !== id)
      : [...favorites, id];
    F(next);
    localStorage.favorites = JSON.stringify(next);
  }
  const [items, itemsSet] = useState<Deal[]>(db ? [] : catalog.map(enrich)),
    [filter, setFilter] = useState(blank),
    [map, setMap] = useState(false),
    [position, positionSet] = useState<Point | null>(null),
    [label, setLabel] = useState(""),
    [now, setNow] = useState(0),
    [loaded, setLoaded] = useState(!db),
    [failed, fail] = useState(false);
  async function refresh() {
    try {
      itemsSet(await market(account.early));
      fail(false);
    } catch {
      fail(true);
    }
    setLoaded(true);
  }
  useEffect(() => {
    refresh();
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 15000);
    // Prices can fall, and scheduled deals appear, while the page is open.
    const update = setInterval(() => document.hidden || refresh(), 60000);
    return () => {
      clearInterval(timer);
      clearInterval(update);
    };
  }, [account.uid, account.early]);
  useEffect(() => {
    const fresh = items.find((d) => d.id === detail.id);
    if (fresh) D(fresh);
  }, [items]);
  useEffect(() => {
    if (!route.startsWith("#deal/")) return;
    const id = route.slice(6);
    history.replaceState(null, "", location.pathname);
    setRoute("");
    // Alerts can be about deals posted after this list was loaded.
    market(account.early)
      .then((rows) => {
        itemsSet(rows);
        const wanted = rows.find((d) => String(d.id) === id);
        if (wanted) show(wanted);
        else setTold("dealGone");
      })
      .catch(() => fail(true));
  }, [route]);
  useEffect(() => {
    // Alerts arrive in the language chosen here.
    const chosen = localStorage.lang === "tr" ? "tr" : "en";
    if (account.lang && account.lang !== chosen)
      db!.rpc("set_alerts", { lang: chosen }).then(account.reload);
  }, [account.lang, lang]);
  async function follow(shop: string, on: boolean) {
    if (!account.uid) return M("account");
    await db!.rpc("follow", { shop, on });
    account.reload();
  }
  async function tellMe(action: string, body: object) {
    if (!account.uid) {
      setResume(action === "wait");
      return M("account");
    }
    const { error } = await db!.rpc(action, body);
    setTold(error ? problem(error) : action + "_ok");
    if (action === "wait") refresh();
    if (action === "flash_near") account.reload();
  }
  async function wish(product: string, on: boolean) {
    if (!account.uid) {
      setResume(modal === "deal");
      return M("account");
    }
    await db!.rpc("wish", { product, on });
    account.reload();
  }
  // Where "nearby" is measured from: a chosen postcode or location, or an area.
  const place = {
    ...(position || centres[area]),
    name: position ? label : areas[area],
  };
  const soldOut = (d: Deal) => !!db && !d.offer && !d.stock;
  const miles = (d: Deal) =>
    position
      ? distances(position, { lat: d.lat!, lng: d.lng! })
      : d.distance[area];
  const active = items.filter((d) => !d.ends || d.end > now);
  // Deals this customer may reserve before everyone else.
  const early = (d: Deal) => account.early && !!now && d.opens! > now;
  // A paid boost lifts a deal for people nearby, and is always labelled.
  const lifted = (d: Deal) => !!now && d.boosted! > now && miles(d) <= 3;
  const groups = directory(active, miles),
    group = groups.find((x) => x.d.shopId === route.slice(6));
  const home = view === "discover" && !shopRoute && !all && !paper;
  const visibleGroups = groups.filter(({ d }) =>
    (d.shop + " " + d.address)
      .toLocaleLowerCase(lang)
      .includes(term.trim().toLocaleLowerCase(lang)),
  );
  const heading = role
    ? t(
        (
          {
            post: "manage",
            apply: "join",
            review: "queue",
            inbox: "alerts",
            perks: "perks",
            privacy: "yourData",
          } as Record<string, string>
        )[role] || role,
      )
    : paper
      ? t("paper_" + paper)
      : joining
        ? t("join")
        : all
          ? t("allShops")
          : shopRoute
            ? group?.d.shop
            : view !== "discover" && t(view);
  useEffect(() => {
    document.title = heading ? heading + " · Yakala" : "Yakala";
  }, [heading]);
  const show = (d: Deal) => {
    D(d);
    setQuantity(1);
    setTrouble("");
    setTold("");
    M("deal");
  };
  async function reserve() {
    if (!account.uid) {
      setResume(true);
      M("account");
      return;
    }
    setBooking(true);
    setTrouble("");
    const { error } = await db!.rpc("reserve", {
      target: detail.id,
      quantity,
    });
    setBooking(false);
    refresh();
    if (error) setTrouble(problem(error));
    else go("book");
  }
  const closing = (d: Deal) =>
    d.ends
      ? d.end
      : new Date(
          london(new Date(now)).slice(0, 10) + "T" + d.time.slice(-5) + ":00Z",
        ).getTime();
  const list = shopRoute
    ? group?.rows || []
    : all
      ? []
      : active
          .filter((d) => matches(d, filter, miles(d), now))
          .filter((d) =>
            view === "saved"
              ? favorites.includes(d.id)
              : view === "discover" && offers === !!d.offer && !soldOut(d),
          )
          .filter((d) =>
            ((d.title || t(d.key)) + " " + d.shop)
              .toLocaleLowerCase(lang)
              .includes(query.trim().toLocaleLowerCase(lang)),
          )
          .sort((a, b) =>
            sort === "sort"
              ? +early(b) - +early(a) ||
                +lifted(b) - +lifted(a) ||
                +!!b.flash - +!!a.flash ||
                miles(a) - miles(b)
              : sort === "end"
                ? closing(a) - closing(b)
                : a.price - b.price,
          );
  function info(d: Deal, compact = false) {
    return (
      <div className="info">
        <div className={"row muted" + (compact ? " miles" : "")}>
          {!compact && (
            <>
              <Store size={15} />
              {d.shop}
              <span>·</span>
            </>
          )}
          {miles(d)} mi
        </div>
        <h2>{d.title || t(d.key)}</h2>
        {(d.boosted! > now ||
          d.bag ||
          d.drop ||
          d.flash ||
          d.serve ||
          early(d)) && (
          <div className="row extras">
            {d.boosted! > now && (
              <small className="sponsored">{t("sponsored")}</small>
            )}
            {early(d) && (
              <small className="first">
                {t("firstPick", { time: moment(d.opens!) })}
              </small>
            )}
            {d.flash && <Countdown end={d.end} />}
            {d.bag && <small>{t("bag")}</small>}
            {d.drop && <small>{t("dropping")}</small>}
            {d.serve && <small>{t(d.serve)}</small>}
          </div>
        )}
        <div className="row muted">
          <Clock3 size={15} />
          {(!d.starts || (d.today && !!d.stock)) &&
            t(d.stock ? "today" : "valid")}{" "}
          {when(d)}
        </div>
        <div className="row price">
          £{d.price.toFixed(2)} <s>£{d.old.toFixed(2)}</s>
          {!!d.stock && <small>{t("left", { n: d.stock })}</small>}
          {soldOut(d) && <small>{t("soldOut")}</small>}
        </div>
      </div>
    );
  }
  const searchBox = (
    <form
      className="row search"
      onSubmit={(e) => {
        e.preventDefault();
        document
          .getElementById(all ? "directory" : "results")
          ?.scrollIntoView({ behavior: "smooth" });
      }}
    >
      <Search />
      <input
        type="search"
        aria-label={t("search")}
        placeholder={t("search")}
        value={all ? term : query}
        onChange={(e) => {
          setTold("");
          if (all) setTerm(e.target.value);
          else Q(e.target.value);
        }}
      />
      <button aria-label={t("browse")}>
        <ArrowRight />
      </button>
    </form>
  );
  const nav = (
    <nav aria-label={t("menu")}>
      {[Compass, Heart, Ticket].map((Icon, i) => {
        const k = ["discover", "saved", "book"][i];
        return (
          <button
            key={k}
            aria-pressed={view === k && !shopRoute && !all}
            onClick={() => go(k)}
          >
            <Icon />
            {t(k)}
          </button>
        );
      })}
    </nav>
  );
  const language = (
    <div className="flags">
      {["en", "tr"].map((code) =>
        code === lang ? (
          <button
            key={code}
            aria-label={code === "tr" ? "Türkçe" : "English"}
            lang={code}
            aria-pressed="true"
          >
            <Flag code={code} />
          </button>
        ) : (
          <button key={code} aria-label={t("language")} onClick={change}>
            <Flag code={code} />
          </button>
        ),
      )}
    </div>
  );
  return (
    <>
      <button className="skip" onClick={() => main.current?.focus()}>
        {t("skip")}
      </button>
      <header>
        <div className="wrap row">
          <button className="logo" onClick={() => go("discover")}>
            <img width="37" alt="" src="/mark.svg" />
            Yakala
          </button>
          {!role && (
            <button className="location" onClick={() => M("area")}>
              <MapPin />
              {position ? label || t("here") : areas[area]}
              <ChevronDown size={16} />
            </button>
          )}
          {!role && nav}
          <div className="row tools">
            {language}
            {db && account.uid && (
              <button
                className="bell"
                aria-label={
                  t("alerts") +
                  (account.unread ? " (" + account.unread + ")" : "")
                }
                onClick={() => R("inbox")}
              >
                <Bell />
                {account.unread > 0 && (
                  <span aria-hidden="true">{Math.min(account.unread, 99)}</span>
                )}
              </button>
            )}
            <button className="primary" onClick={() => M("account")}>
              <UserRound />
              {t(account.email ? "account" : "sign")}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap" ref={main} tabIndex={-1}>
        {db && account.invites.length > 0 && (
          <Invitations invites={account.invites} done={account.reload} />
        )}
        {paper && !role ? (
          <Legal name={paper} back={() => go("discover")} />
        ) : joining && !role ? (
          <Join
            claim={route.startsWith("#claim/") ? route.slice(7) : ""}
            back={() => go("discover")}
            mine={
              !db || account.uid
                ? () => {
                    setStarting(null);
                    R("apply");
                  }
                : null
            }
            start={(details) => {
              setStarting(details);
              if (db && !account.uid) {
                setSignFirst(true);
                M("account");
              } else R("apply");
            }}
          />
        ) : role === "post" ? (
          <Post
            key={account.uid + desk.shop + desk.report}
            first={desk.shop}
            report={desk.report}
            mode={role}
            rows={active}
            refresh={refresh}
            back={() => go("discover")}
            view={show}
          />
        ) : role === "apply" || role === "review" ? (
          <Business
            key={role + account.uid}
            review={role === "review"}
            uid={account.uid}
            admin={account.assigned.includes("admin")}
            back={() => go("discover")}
            navigate={R}
            first={role === "apply" ? starting : null}
          />
        ) : role === "inbox" ? (
          account.uid ? (
            <Inbox
              key={account.uid}
              back={() => go("discover")}
              changed={account.reload}
              near={account.near}
              wishes={account.wishes}
              place={place}
              open={(n) => {
                if (n.data.deal) location.hash = "deal/" + n.data.deal;
                else if (n.data.business) {
                  setDesk({
                    shop: n.data.business,
                    report: n.kind === "month",
                  });
                  R("post");
                } else if (/^(shop_approved|removed|review)$/.test(n.kind))
                  R("post");
                else if (/^(reward|ref_slot|ref_pardon)$/.test(n.kind))
                  R("perks");
                else if (n.kind === "shop_rejected") R("apply");
                else if (n.kind === "report") R("admin");
                else if (/^(invited|report_done)$/.test(n.kind)) go("discover");
                else go("book");
              }}
            />
          ) : (
            <div className="empty">
              <p>{t("signForAlerts")}</p>
              <button className="primary" onClick={() => M("account")}>
                {t("sign")}
              </button>
            </div>
          )
        ) : role === "perks" && account.uid ? (
          <Perks key={account.uid} back={() => go("discover")} />
        ) : role === "privacy" && account.uid ? (
          <Privacy
            email={account.email}
            owner={account.assigned.includes("owner")}
            back={() => go("discover")}
            gone={async () => {
              forgetReservations();
              await account.reload();
              go("discover");
              setTold("accountGone");
            }}
          />
        ) : db && role === "admin" ? (
          <Admin
            back={() => go("discover")}
            review={() => R("review")}
            changed={refresh}
          />
        ) : role ? (
          <Dashboard
            manage={() => R("post")}
            key={role}
            role={role}
            back={() => go("discover")}
          />
        ) : (
          <>
            {(shopRoute || all) && (
              <button
                className="backShop"
                onClick={() => {
                  go("discover");
                }}
              >
                <ArrowLeft />
                {t("back")}
              </button>
            )}
            {shopRoute && group && (
              <Storefront
                key={"front-" + group.d.shopId}
                group={group}
                visit={visit}
                others={groups.filter(
                  (g) =>
                    !!g.d.brand &&
                    g.d.brand === group.d.brand &&
                    g.d.shopId !== group.d.shopId,
                )}
                following={account.follows.includes(group.d.shopId!)}
                follow={() =>
                  follow(
                    group.d.shopId!,
                    !account.follows.includes(group.d.shopId!),
                  )
                }
              />
            )}
            {all && (
              <>
                <div className="row title">
                  <h1>{t("allShops")}</h1>
                  {searchBox}
                </div>
                <Vendors
                  groups={visibleGroups}
                  visit={visit}
                  full
                  expand={() => {}}
                />
                {!visibleGroups.length && <p>{t("none")}</p>}
                {db && (
                  <Unclaimed
                    open={(id) => {
                      location.hash = "claim/" + id;
                    }}
                  />
                )}
              </>
            )}
            {home && /^(accountGone|dealGone|boostPaid)$/.test(told) && (
              <p role="status" className="invitation">
                {t(told)}
              </p>
            )}
            {home && (
              <>
                <Banner groups={groups} visit={visit}>
                  {searchBox}
                </Banner>
                {(!!groups.length || !loaded) && (
                  <Vendors
                    waiting={!loaded}
                    groups={groups}
                    visit={visit}
                    full={false}
                    expand={() => {
                      setTerm("");
                      location.hash = "shops";
                    }}
                  />
                )}
              </>
            )}
            {!shopRoute && !all && (
              <div className="resultHead" id="results">
                <div className="row title">
                  <h1>{t(view === "discover" ? "near" : view)}</h1>
                  {!db && <span className="badge">{t("demo")}</span>}
                  {view === "saved" && searchBox}
                </div>
                {view !== "book" && (
                  <div className="row tabs">
                    {view === "discover" &&
                      [Timer, Tags].map((I, i) => (
                        <button
                          key={i}
                          aria-pressed={offers === !!i}
                          onClick={() => O(!!i)}
                        >
                          <I />
                          {t(i ? "offers" : "last")}
                        </button>
                      ))}
                    <label className="row sort">
                      <ArrowUpDown size={16} />
                      {t(sort)}
                      <ChevronDown size={15} />
                      <select
                        aria-label={t("sort")}
                        value={sort}
                        onChange={(e) => S(e.target.value)}
                      >
                        {["sort", "end", "cheap"].map((k) => (
                          <option key={k} value={k}>
                            {t(k)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
              </div>
            )}
            {!shopRoute && !all && view !== "book" && (
              <Toolbar
                areas={[...new Set(active.map((d) => district(d.address)))]
                  .filter(Boolean)
                  .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))}
                filter={filter}
                set={(f) => {
                  setTold("");
                  setFilter(f);
                }}
                map={map}
                flip={() => setMap(!map)}
              />
            )}
            {db &&
              home &&
              (account.near === null || told === "flash_near_ok") &&
              active.some((d) => d.flash && !soldOut(d)) && (
                <div className="row saveSearch">
                  {told === "flash_near_ok" ? (
                    <p role="status">{t(told)}</p>
                  ) : (
                    <button
                      onClick={() =>
                        tellMe("flash_near", { on: true, ...place })
                      }
                    >
                      <Bell />
                      {t("flashTell", { place: place.name || t("here") })}
                    </button>
                  )}
                </div>
              )}
            {db && home && (query.trim() || filter.category) && (
              <div className="row saveSearch">
                <button
                  onClick={() =>
                    tellMe("save_search", {
                      words: query.trim(),
                      category: filter.category,
                      max: +filter.max ? Math.round(+filter.max * 100) : null,
                      radius: +filter.radius || null,
                      tags: filter.tags.filter((k) => diet.includes(k)),
                      ...(position || centres[area]),
                    })
                  }
                >
                  <Bell />
                  {t("saveSearch")}
                </button>
                {told &&
                  !/^(accountGone|dealGone|boostPaid|flash_near_ok)$/.test(
                    told,
                  ) && <p role="status">{t(told)}</p>}
              </div>
            )}
            {db && home && <InstallCard back />}
            {loaded && !shopRoute && !all && !(db && view === "book") && (
              <p role="status" className="sr-only">
                {t("found", { n: list.length })}
              </p>
            )}
            {failed && (
              <button onClick={refresh}>
                {t("failed")} {t("refresh")}
              </button>
            )}
            {map && !shopRoute && list.length > 0 ? (
              <>
                <p>{!db && t("sampleMap")}</p>
                <MapView
                  rows={list}
                  centre={position || centres[area]}
                  open={show}
                />
              </>
            ) : (
              <div className="cards">
                {list.map((d) => (
                  <article key={d.id} className="listing">
                    {!shopRoute && (
                      <button
                        className="visitShop"
                        aria-label={t("visit") + " " + d.shop}
                        onClick={() => visit(d)}
                      >
                        <Store />
                        <span>{d.shop}</span>
                        <ChevronRight />
                      </button>
                    )}
                    <button className="card" onClick={() => show(d)}>
                      <img
                        loading="lazy"
                        decoding="async"
                        src={d.photo}
                        alt=""
                      />
                      <b>−{d.discount}%</b>
                      {info(d, !shopRoute)}
                    </button>

                    <button
                      aria-label={t(
                        favorites.includes(d.id) ? "remove" : "save",
                      )}
                      className="heart"
                      aria-pressed={favorites.includes(d.id)}
                      onClick={() => toggle(d.id)}
                    >
                      <Heart
                        fill={
                          favorites.includes(d.id) ? "currentColor" : "none"
                        }
                      />
                    </button>
                  </article>
                ))}
              </div>
            )}
            {db && shopRoute && group && (
              <ShopReviews
                key={"reviews-" + group.d.shopId}
                shop={group.d.shopId!}
              />
            )}
            {db && view === "book" && !shopRoute && !all && (
              <Reservations
                uid={account.uid}
                signIn={() => M("account")}
                explore={() => go("discover")}
                changed={refresh}
              />
            )}
            {!all && !list.length && !(db && view === "book" && !shopRoute) && (
              <div className="empty">
                <p>
                  {t(
                    !loaded
                      ? "busy"
                      : shopRoute
                        ? "shopGone"
                        : view === "book"
                          ? "nobook"
                          : view === "saved" && !favorites.length
                            ? "nosave"
                            : "none",
                  )}
                </p>
                <button
                  className="primary"
                  onClick={() =>
                    view === "book" || shopRoute
                      ? go("discover")
                      : (Q(""), setFilter(blank), V("discover"))
                  }
                >
                  {t(view === "book" || shopRoute ? "discover" : "reset")}
                </button>
              </div>
            )}
            {db && view === "saved" && !shopRoute && !all && (
              <section className="wishBox">
                <h2>{t("productAlerts")}</h2>
                <p>{t("productHint")}</p>
                <Wishes chosen={account.wishes} toggle={wish} />
              </section>
            )}
            {db && shopRoute && group && (
              <ReportProblem
                key={"report-" + group.d.shopId + account.uid}
                shop={group.d.shopId!}
                uid={account.uid}
                signIn={() => M("account")}
              />
            )}
            <footer>
              <button
                onClick={() => {
                  location.hash = "business";
                }}
              >
                {t("join")}
                <ChevronRight />
              </button>
              {!db && t("sample")}
              <button onClick={() => M("account")}>
                {t("views")}
                <ChevronRight />
              </button>
              <PaperLinks />
            </footer>
          </>
        )}
      </main>
      <dialog
        ref={dialog}
        aria-label={
          modal === "area"
            ? t("where")
            : modal === "deal" || modal === "offer"
              ? detail.title || t(detail.key)
              : t(account.email ? "account" : "sign")
        }
        onCancel={() => {
          setResume(false);
          setSignFirst(false);
          M("");
        }}
        onClick={(e) => {
          if (e.target === dialog.current) {
            setSignFirst(false);
            M("");
          }
        }}
      >
        <div className="panel" ref={panel} tabIndex={-1}>
          <div className="row">
            {language}
            <button
              className="ml-auto"
              aria-label={t("close")}
              onClick={() => {
                setSignFirst(false);
                M("");
              }}
            >
              <X />
            </button>
          </div>
          {modal === "area" ? (
            <>
              <h2>{t("where")}</h2>
              <Locate
                set={(p, name) => {
                  positionSet(p);
                  setLabel(name);
                  M("");
                }}
              />
              {areas.map((a, i) => (
                <button
                  className="wide"
                  key={a}
                  onClick={() => {
                    positionSet(null);
                    A(i);
                    localStorage.area = i;
                    M("");
                  }}
                >
                  <MapPin />
                  {a}
                  {area === i && <Check />}
                </button>
              ))}
            </>
          ) : modal === "offer" ? (
            <OfferPass
              key={"pass-" + detail.id}
              d={detail}
              title={detail.title || t(detail.key)}
              changed={refresh}
              signIn={
                account.uid
                  ? null
                  : () => {
                      setResume(true);
                      M("account");
                    }
              }
            />
          ) : modal === "deal" ? (
            <>
              <img className="rounded-xl" src={detail.photo} alt="" />
              {info(detail)}
              {!shopRoute && (
                <button className="wide" onClick={() => visit(detail)}>
                  <Store />
                  {t("visit")} · {detail.shop}
                  <ChevronRight />
                </button>
              )}
              <div className="detailText">
                {detail.bag && <p>{t("bagNote")}</p>}
                {detail.drop && <p>{t("dropNote")}</p>}
                <p>{detail.description}</p>
                <strong>{detail.address}</strong>
                <p>
                  {t("hoursShort")} · {detail.hours}
                </p>
                {detail.tags?.map((k) => (
                  <span className="badge" key={k}>
                    {t(k)}
                  </span>
                ))}
                <p>
                  {t("allergens")} ·{" "}
                  {detail.allergens || (!detail.title ? t("sampleFood") : "—")}
                </p>
                {isFood(detail.category) && (
                  <p className="askFirst">{t("askAllergens")}</p>
                )}
                {detail.use_by && (
                  <p>
                    {t("useBy")} · {detail.use_by}
                  </p>
                )}
                {detail.best_before && (
                  <p>
                    {t("bestBefore")} · {detail.best_before}
                  </p>
                )}
                {!detail.offer && (
                  <p>
                    {t("window")} · {detail.minutes}
                  </p>
                )}
                {detail.offer && <Limits d={detail} />}
                <div className="reach">
                  <Reach d={detail} />
                </div>
                <a
                  className="wide"
                  href={
                    "https://www.google.com/maps/dir/?api=1&destination=" +
                    encodeURIComponent(detail.address || "")
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("directions")}
                </a>
              </div>
              {detail.offer && (
                <button className="wide primary" onClick={() => M("offer")}>
                  {t("show")}
                </button>
              )}
              {soldOut(detail) && (
                <div className="reserveBox">
                  <strong>{t("soldOut")}</strong>
                  {told ? (
                    <p role="status">{t(told)}</p>
                  ) : (
                    <button
                      className="wide primary"
                      onClick={() => tellMe("wait", { target: detail.id })}
                    >
                      <Bell />
                      {t("waitFor")}
                    </button>
                  )}
                </div>
              )}
              {db && !detail.offer && !soldOut(detail) && (
                <div className="reserveBox">
                  <div className="row">
                    <span>{t("quantity")}</span>
                    <button
                      aria-label={t("fewer")}
                      disabled={quantity <= 1}
                      onClick={() => setQuantity(quantity - 1)}
                    >
                      −
                    </button>
                    <output aria-live="polite">{quantity}</output>
                    <button
                      aria-label={t("more")}
                      disabled={quantity >= Math.min(99, detail.stock)}
                      onClick={() => setQuantity(quantity + 1)}
                    >
                      +
                    </button>
                  </div>
                  {trouble && <p role="alert">{t(trouble)}</p>}
                  <button
                    className="wide primary"
                    disabled={booking}
                    onClick={reserve}
                  >
                    {t(booking ? "busy" : "reserveFor", {
                      price: "£" + (detail.price * quantity).toFixed(2),
                    })}
                  </button>
                  {early(detail) && (
                    <p className="notice">
                      {t("firstPickNote", { time: moment(detail.opens!) })}
                    </p>
                  )}
                  <p>{t("reserveNote", { n: detail.minutes! })}</p>
                </div>
              )}
              <p>{t(detail.offer ? "offerinfo" : "store")}</p>
              {!db && <p>{t("sample")}</p>}
              <button
                className={"wide" + (db && !detail.offer ? "" : " primary")}
                onClick={() => toggle(detail.id)}
              >
                {t(favorites.includes(detail.id) ? "remove" : "save")}
              </button>
              {db && inDeal(detail).length > 0 && (
                <div className="share">
                  <strong>{t("tellAbout")}</strong>
                  <Wishes
                    list={inDeal(detail)}
                    chosen={account.wishes}
                    toggle={wish}
                  />
                </div>
              )}
              <Share
                key={"share-" + detail.id}
                d={detail}
                title={detail.title || t(detail.key)}
              />
              <ReportProblem
                key={"report-" + detail.id + account.uid}
                shop={detail.shopId!}
                deal={String(detail.id)}
                uid={account.uid}
                signIn={() => {
                  setResume(true);
                  M("account");
                }}
              />
            </>
          ) : (
            <Account
              {...account}
              failed={failedSign}
              done={async () => {
                await account.reload();
                setFailedSign(false);
                M(resume ? "deal" : "");
                if (signFirst) R("apply");
                setSignFirst(false);
                setResume(false);
              }}
              leave={async () => {
                forgetReservations();
                await account.reload();
                go("discover");
              }}
              open={(r) => {
                setStarting(null);
                setDesk({ shop: "", report: false });
                R(r);
                M("");
              }}
            />
          )}
        </div>
      </dialog>
    </>
  );
}
