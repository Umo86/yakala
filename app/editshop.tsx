import { useState } from "react";
import { useTranslations } from "next-intl";
import { Settings2 } from "lucide-react";
import type { Shop } from "../lib/market";
import { db } from "./account";
import { ratings } from "../lib/business";
import { useOptions } from "./options";

export function EditShop({
  shop,
  refresh,
}: {
  shop: Shop;
  refresh: () => Promise<void>;
}) {
  const t = useTranslations(),
    [msg, set] = useState("");
  const data = db
    ? shop
    : {
        ...shop,
        ...JSON.parse(sessionStorage.getItem("profile-" + shop.id) || "{}"),
      };
  const food = useOptions().isFood(shop.category);
  return (
    <details className="profileEditor">
      <summary>
        <Settings2 />
        {t("profile")} · {shop.name}
      </summary>
      <form
        className="shop"
        onSubmit={async (e) => {
          e.preventDefault();
          const values = new FormData(e.currentTarget);
          const details = {
            hours: String(values.get("hours")).trim(),
            bio: String(values.get("bio")).trim(),
            publicPhone: String(values.get("publicPhone")).replace(
              /[ ()-]/g,
              "",
            ),
            booking: String(values.get("booking")).trim(),
            ...(food
              ? {
                  hygiene: String(values.get("hygiene")),
                  registered:
                    !!data.registered || values.get("registered") === "on",
                }
              : {}),
          };
          if (
            details.hours.length < 3 ||
            (details.booking &&
              !/^https:\/\/\S+\.\S+$/.test(details.booking)) ||
            (details.publicPhone &&
              !/^([+]44|0)\d{9,10}$/.test(details.publicPhone))
          )
            return set("badForm");
          set("busy");
          if (db) {
            const { error } = await db.rpc("profile", {
              shop: shop.id,
              details,
            });
            if (error) return set("failed");
          } else
            sessionStorage.setItem(
              "profile-" + shop.id,
              JSON.stringify(details),
            );
          await refresh();
          set("published");
        }}
      >
        <strong>{shop.name}</strong>
        <p>
          {shop.address}, {shop.postcode}
        </p>
        <p>{t("publicNote")}</p>
        <label>
          {t("bio")}
          <textarea name="bio" maxLength={300} defaultValue={data.bio} />
        </label>
        <label>
          {t("hours")}
          <textarea
            name="hours"
            required
            minLength={3}
            maxLength={350}
            defaultValue={data.hours}
          />
        </label>
        <label>
          {t("publicPhone")}
          <input
            name="publicPhone"
            type="tel"
            defaultValue={data.publicPhone}
            maxLength={24}
          />
        </label>
        <label>
          {t("bookingLink")}
          <input
            name="booking"
            type="url"
            placeholder="https://"
            pattern="https://.+"
            defaultValue={data.booking}
            maxLength={350}
          />
        </label>
        {food && (
          <>
            <label>
              {t("hygiene")}
              <select name="hygiene" defaultValue={data.hygiene || ""}>
                {ratings.map((k) => (
                  <option key={k} value={k}>
                    {!k
                      ? t("hygieneNone")
                      : /^\d$/.test(k)
                        ? t("hygieneOf", { n: k })
                        : t("hygiene_" + k)}
                  </option>
                ))}
              </select>
            </label>
            <p>{t("hygieneHint")}</p>
            {!data.registered && (
              <label className="switch">
                <input type="checkbox" name="registered" />
                {t("registered")}
              </label>
            )}
          </>
        )}
        <button className="primary" disabled={msg === "busy"}>
          {t("update")}
        </button>
        {msg && <p role="status">{t(msg)}</p>}
      </form>
    </details>
  );
}
