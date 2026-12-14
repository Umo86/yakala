import { useEffect, useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { Map, SlidersHorizontal, List, Navigation } from "lucide-react";
import {
  blank,
  Filter,
  tags,
  Point,
  gps,
  lookup,
  placeName,
} from "../lib/market";
import { useOptions } from "./options";
import { Deal } from "../lib/catalog";
export function Locate({ set }: { set: (p: Point, label: string) => void }) {
  const t = useTranslations(),
    [code, C] = useState(""),
    [busy, B] = useState(false),
    [err, E] = useState(false);
  async function find(post: boolean) {
    B(true);
    E(false);
    try {
      set(
        await (post ? lookup(code) : gps()),
        post ? code.trim().toUpperCase() : "",
      );
    } catch {
      E(true);
    } finally {
      B(false);
    }
  }
  return (
    <form
      className="locationForm"
      onSubmit={(e) => {
        e.preventDefault();
        find(true);
      }}
    >
      <button
        type="button"
        className="wide primary"
        disabled={busy}
        onClick={() => find(false)}
      >
        <Navigation />
        {t("nearby")}
      </button>
      <input
        className="wide"
        required
        maxLength={10}
        placeholder={t("postcode")}
        aria-label={t("postcode")}
        value={code}
        onChange={(e) => C(e.target.value)}
      />
      <button className="wide" disabled={busy}>
        {t("find")}
      </button>
      <p>{t("locationNote")}</p>
      {err && <p role="alert">{t("locError")}</p>}
    </form>
  );
}
export function Toolbar({
  filter,
  set,
  map,
  flip,
  areas,
}: {
  areas: string[];
  filter: Filter;
  set: (v: Filter) => void;
  map: boolean;
  flip: () => void;
}) {
  const t = useTranslations(),
    { pick, category } = useOptions(),
    [more, F] = useState(false);
  return (
    <div className="filterBar">
      <div className="chips">
        {["", ...pick(filter.category)].map((k) => (
          <button
            key={k}
            aria-pressed={filter.category === k}
            onClick={() => set({ ...filter, category: k })}
          >
            {k ? category(k) : t("allCats")}
          </button>
        ))}
      </div>
      <div className="row">
        <button aria-expanded={more} onClick={() => F(!more)}>
          <SlidersHorizontal />
          {t("filters")}
          {filter.radius || filter.max || filter.tags.length > 0 ? " •" : ""}
        </button>
        {(areas.length > 1 || filter.area) && (
          <select
            className={filter.area ? "areaPick on" : "areaPick"}
            aria-label={t("areaPick")}
            value={filter.area}
            onChange={(e) => set({ ...filter, area: e.target.value })}
          >
            <option value="">{t("areaAll")}</option>
            {[
              ...new Set([...areas, ...(filter.area ? [filter.area] : [])]),
            ].map((k) => (
              <option key={k} value={k}>
                {placeName(k)}
              </option>
            ))}
          </select>
        )}
        <button onClick={flip}>
          {map ? <List /> : <Map />}
          {t(map ? "list" : "map")}
        </button>
      </div>
      {more && (
        <div className="refine">
          {(["max", "radius"] as const).map((key) => (
            <label key={key}>
              {t(key === "max" ? "maxPrice" : "radius")}
              <input
                type="number"
                min="0"
                step=".1"
                placeholder={t("any")}
                value={filter[key]}
                onChange={(e) => set({ ...filter, [key]: e.target.value })}
              />
            </label>
          ))}
          {tags.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={filter.tags.includes(k)}
                onChange={(e) =>
                  set({
                    ...filter,
                    tags: e.target.checked
                      ? [...filter.tags, k]
                      : filter.tags.filter((v) => v !== k),
                  })
                }
              />
              {t(k)}
            </label>
          ))}
          <button onClick={() => set(blank)}>{t("reset")}</button>
          <button className="primary" onClick={() => F(false)}>
            {t("showResult")}
          </button>
        </div>
      )}
    </div>
  );
}
export function MapView({
  rows,
  centre,
  open,
}: {
  rows: Deal[];
  centre: Point;
  open: (d: Deal) => void;
}) {
  const el = useRef<HTMLDivElement>(null),
    t = useTranslations();
  const callback = useRef(open);
  callback.current = open;
  const sig = JSON.stringify([
    rows.map((d) => [d.id, d.lat, d.lng, d.price]),
    centre,
  ]);
  useEffect(() => {
    let cancelled = false,
      remove = () => {};
    import("leaflet").then((L) => {
      if (cancelled || !el.current) return;
      const map = L.map(el.current, { scrollWheelZoom: false }).setView(
        centre,
        13,
      );
      remove = () => map.remove();
      const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
      L.tileLayer(
        token
          ? "https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/256/{z}/{x}/{y}?access_token=" +
              token
          : "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        {
          attribution:
            (token ? "© Mapbox · " : "") +
            '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>',
          maxZoom: 19,
        },
      ).addTo(map);
      L.circleMarker(centre, {
        color: "#1251c5",
        radius: 7,
        fillOpacity: 1,
      }).addTo(map);
      const bounds = L.latLngBounds([centre]);
      const seen = new Set<string>();
      for (const d of rows) {
        const p = { lat: d.lat!, lng: d.lng! },
          key = p.lat + "," + p.lng;
        if (seen.has(key)) continue;
        seen.add(key);
        bounds.extend(p);
        L.marker(p, {
          title: d.shop,
          icon: L.divIcon({
            className: "mapPin",
            iconSize: [62, 32],
            html: "£" + Number(d.price).toFixed(2),
          }),
        })
          .on("click", () => callback.current(d))
          .addTo(map);
      }
      map.fitBounds(bounds, { padding: [42, 42], maxZoom: 16 });
    });
    return () => {
      cancelled = true;
      remove();
    };
  }, [sig]);
  return (
    <div className="mapWrap">
      <div ref={el} aria-label={t("map")} className="streetMap" />
      <div className="mapList">
        {rows.map((d) => (
          <button key={d.id} onClick={() => open(d)}>
            <img loading="lazy" src={d.photo} alt="" />
            <span>
              {d.title || t(d.key)}
              <p>{d.shop}</p>
            </span>
            <strong>£{d.price.toFixed(2)}</strong>
          </button>
        ))}
      </div>
    </div>
  );
}
