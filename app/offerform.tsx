import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Deal } from "../lib/catalog";
import { london } from "../lib/market";
import { useDays } from "./offers";

/** Extra questions on the posting form for offers shown in the shop. */
export function OfferFields({ d }: { d: Deal | null }) {
  const t = useTranslations(),
    day = useDays(),
    [repeat, setRepeat] = useState(!!d?.days);
  return (
    <div className="extra">
      <label className="switch">
        <input
          type="checkbox"
          name="repeat"
          checked={repeat}
          onChange={(e) => {
            setRepeat(e.target.checked);
            // A new deal ends in two hours, which makes no sense for a weekly offer.
            const end = e.target.form!.elements.namedItem(
              "ends",
            ) as HTMLInputElement;
            const week = london(new Date(Date.now() + 7 * 86400000));
            if (e.target.checked && end.value < week)
              end.value = london(new Date(Date.now() + 28 * 86400000));
          }}
        />
        {t("repeat")}
      </label>
      {repeat && (
        <>
          <fieldset className="days">
            <legend>{t("repeatDays")}</legend>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => (
              <label key={n}>
                <input
                  type="checkbox"
                  name="day"
                  value={n}
                  aria-label={day(n, "long")}
                  defaultChecked={d?.days ? d.days.includes(n) : n < 6}
                />
                <span>{day(n)}</span>
              </label>
            ))}
          </fieldset>
          <div className="pair">
            <label>
              {t("repeatFrom")}
              <input
                name="day_from"
                type="time"
                required
                defaultValue={d?.from || "12:00"}
              />
            </label>
            <label>
              {t("repeatTo")}
              <input
                name="day_to"
                type="time"
                required
                defaultValue={d?.to || "15:00"}
              />
            </label>
          </div>
          <p>{t("repeatHint")}</p>
        </>
      )}
      <label>
        {t("limitEach")}
        <select name="limit" defaultValue={d?.limit || ""}>
          <option value="">{t("limitNone")}</option>
          <option value="once">{t("limit_once")}</option>
          <option value="daily">{t("limit_daily")}</option>
        </select>
      </label>
      <label>
        {t("limitAll")}
        <input
          name="cap"
          type="number"
          min="1"
          max="9999"
          placeholder={t("limitNone")}
          defaultValue={d?.cap || ""}
        />
      </label>
      <p>{t("limitHint")}</p>
    </div>
  );
}

/** Reads the questions above, or throws when the days or times make no sense. */
export function offerDetails(data: FormData) {
  const v = (k: string) => String(data.get(k) || "");
  const days = data.get("repeat") ? data.getAll("day").map(Number) : null;
  if (days && (!days.length || v("day_from") >= v("day_to")))
    throw Error("badDays");
  return {
    days,
    from: days && v("day_from"),
    to: days && v("day_to"),
    limit: v("limit") || null,
    cap: +v("cap") || null,
  };
}
