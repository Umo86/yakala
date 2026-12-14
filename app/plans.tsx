import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { loadOptions, useOptions } from "./options";

type Act = (action: string, body: object) => Promise<boolean>;
/** Saves and then refreshes the lists used everywhere else in the app. */
const saver = (act: Act) => async (action: string, body: object) => {
  const ok = await act(action, body);
  if (ok) await loadOptions();
  return ok;
};
/** Shops posting, deals, reservations and pickups for each of the last eight weeks. */
export function Weeks({ rows }: { rows: any[] }) {
  const t = useTranslations(),
    locale = useLocale();
  const day = (ms: number) =>
    new Date(ms).toLocaleDateString(locale === "tr" ? "tr-TR" : "en-GB", {
      day: "numeric",
      month: "short",
      timeZone: "Europe/London",
    });
  return (
    <>
      <p>{t("weeksHint")}</p>
      <div className="scrollTable" tabIndex={0} aria-label={t("weeks")}>
        <table>
          <thead>
            <tr>
              {[
                "weekOf",
                "wk_shops",
                "wk_deals",
                "st_reservations",
                "wk_rate",
              ].map((k) => (
                <th key={k} scope="col">
                  {t(k)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((w, i) => {
              const done = w.collected + w.missed;
              return (
                <tr key={w.start}>
                  <th scope="row">{i ? day(w.start) : t("thisWeek")}</th>
                  <td>{w.shops}</td>
                  <td>{w.deals}</td>
                  <td>{w.reservations}</td>
                  <td>
                    {done ? Math.round((100 * w.collected) / done) + "%" : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>{t("rateHint")}</p>
    </>
  );
}
function Names({ row }: { row?: any }) {
  const t = useTranslations();
  return (
    <>
      {(["en", "tr"] as const).map((k) => (
        <label key={k}>
          {t("name_" + k)}
          <input
            name={k}
            required
            minLength={2}
            maxLength={40}
            defaultValue={row?.[k]}
          />
        </label>
      ))}
    </>
  );
}
function Shown({ row }: { row?: any }) {
  const t = useTranslations();
  return (
    <label className="switch">
      <input
        type="checkbox"
        name="shown"
        defaultChecked={row ? !!row.shown : true}
      />
      {t("canChoose")}
    </label>
  );
}
function CategoryForm({
  row,
  act,
  done,
}: {
  row?: any;
  act: Act;
  done: () => void;
}) {
  const t = useTranslations();
  return (
    <form
      className="shop"
      onSubmit={async (e) => {
        e.preventDefault();
        const v = new FormData(e.currentTarget);
        if (
          await act("save_category", {
            target: row?.id,
            en: v.get("en"),
            tr: v.get("tr"),
            position: Number(v.get("position")),
            shown: v.has("shown"),
            food: v.has("food"),
          })
        )
          done();
      }}
    >
      {row && (
        <div className="row">
          <h2>{row.en}</h2>
          {!!row.food && <span className="badge">{t("foodRules")}</span>}
        </div>
      )}
      {row && <p>{t("categoryUse", { shops: row.shops, deals: row.deals })}</p>}
      <Names row={row} />
      <label>
        {t("position")}
        <input
          name="position"
          type="number"
          required
          min={1}
          max={999}
          defaultValue={row?.position ?? 100}
        />
      </label>
      {!row && (
        <>
          <label className="switch">
            <input type="checkbox" name="food" />
            {t("isFood")}
          </label>
          <p>{t("isFoodHint")}</p>
        </>
      )}
      <Shown row={row} />
      <div className="row">
        <button className="primary">{t("save_changes")}</button>
        {!row && (
          <button type="button" onClick={done}>
            {t("cancel")}
          </button>
        )}
      </div>
    </form>
  );
}
export function Categories({ rows, act }: { rows: any[]; act: Act }) {
  const t = useTranslations(),
    [adding, setAdding] = useState(false),
    save = saver(act);
  return (
    <>
      <p>{t("categoriesHint")}</p>
      {adding ? (
        <CategoryForm act={save} done={() => setAdding(false)} />
      ) : (
        <button className="primary" onClick={() => setAdding(true)}>
          <Plus />
          {t("addCategory")}
        </button>
      )}
      {rows.map((c) => (
        <CategoryForm key={c.id} row={c} act={save} done={() => {}} />
      ))}
    </>
  );
}
function PlanForm({
  row,
  act,
  done,
}: {
  row?: any;
  act: Act;
  done: () => void;
}) {
  const t = useTranslations();
  return (
    <form
      className="shop"
      onSubmit={async (e) => {
        e.preventDefault();
        const v = new FormData(e.currentTarget);
        if (
          await act("save_plan", {
            target: row?.id,
            en: v.get("en"),
            tr: v.get("tr"),
            pence: Math.round(Number(v.get("price")) * 100),
            months: Number(v.get("months")),
            branches: Number(v.get("branches")),
            shown: v.has("shown"),
          })
        )
          done();
      }}
    >
      {row && (
        <>
          <h2>{row.en}</h2>
          <p>{t("planUse", { n: row.shops })}</p>
        </>
      )}
      <Names row={row} />
      <label>
        {t("planPrice")}
        <input
          name="price"
          type="number"
          required
          min="1"
          max="1000"
          step="0.01"
          defaultValue={row ? (row.pence / 100).toFixed(2) : ""}
        />
      </label>
      <label>
        {t("planMonths")}
        <input
          name="months"
          type="number"
          required
          min={1}
          max={24}
          defaultValue={row?.months ?? 3}
        />
      </label>
      <label>
        {t("planBranches")}
        <input
          name="branches"
          type="number"
          required
          min={0}
          max={50}
          defaultValue={row?.branches ?? 3}
        />
      </label>
      <Shown row={row} />
      <div className="row">
        <button className="primary">{t("save_changes")}</button>
        {!row && (
          <button type="button" onClick={done}>
            {t("cancel")}
          </button>
        )}
      </div>
    </form>
  );
}
export function Plans({ value, act }: { value: any; act: Act }) {
  const t = useTranslations(),
    [adding, setAdding] = useState(false),
    save = saver(act);
  return (
    <>
      <p>{t("plansHint")}</p>
      {adding ? (
        <PlanForm act={save} done={() => setAdding(false)} />
      ) : (
        <button className="primary" onClick={() => setAdding(true)}>
          <Plus />
          {t("addPlan")}
        </button>
      )}
      {value.plans.map((p: any) => (
        <PlanForm key={p.id} row={p} act={save} done={() => {}} />
      ))}
      <form
        className="shop"
        onSubmit={(e) => {
          e.preventDefault();
          const v = new FormData(e.currentTarget);
          save("save_boost", {
            pence: Math.round(Number(v.get("price")) * 100),
            hours: Number(v.get("hours")),
          });
        }}
      >
        <h2>{t("f_boosts")}</h2>
        <p>{t("boostsSold", { n: value.boost.sold })}</p>
        <label>
          {t("boostPrice")}
          <input
            name="price"
            type="number"
            required
            min="0.5"
            max="100"
            step="0.01"
            defaultValue={(value.boost.pence / 100).toFixed(2)}
          />
        </label>
        <label>
          {t("boostHours")}
          <input
            name="hours"
            type="number"
            required
            min={1}
            max={168}
            defaultValue={value.boost.hours}
          />
        </label>
        <button className="primary">{t("save_changes")}</button>
      </form>
    </>
  );
}
/** Lets an owner choose between plans. With one plan there is nothing to choose. */
export function PlanPicker({
  value,
  set,
}: {
  value: string;
  set: (id: string) => void;
}) {
  const t = useTranslations(),
    { plans, title, cost } = useOptions();
  if (plans.length < 2) return null;
  return (
    <fieldset className="planPicker">
      <legend>{t("choosePlan")}</legend>
      {plans.map((p) => (
        <label className="switch" key={p.id}>
          <input
            type="radio"
            name="plan"
            checked={value === p.id}
            onChange={() => set(p.id)}
          />
          <span>
            <strong>{title(p)}</strong> {t("trial", cost(p))}
            {p.branches > 0 && " · " + t("branchesIncluded", { n: p.branches })}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
