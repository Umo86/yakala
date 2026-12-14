import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft } from "lucide-react";
import { catalog } from "../lib/catalog";
import { useOptions } from "./options";
export default function Dashboard({
  role,
  manage,
  back,
}: {
  role: string;
  manage: () => void;
  back: () => void;
}) {
  const [section, B] = useState("dash"),
    admin = role === "admin",
    { cost } = useOptions(),
    t = useTranslations();
  return (
    <>
      <button onClick={back}>
        <ArrowLeft />
        {t("back")}
      </button>
      <h1>{t(role)}</h1>
      <p>{t("preview")}</p>
      {!admin && (
        <button className="primary" onClick={manage}>
          {t("manage")}
        </button>
      )}
      <div className="row sections">
        {[
          "dash",
          admin ? "shops" : "deals",
          ...(admin ? ["settings"] : role === "owner" ? ["bill"] : []),
        ].map((k) => (
          <button aria-pressed={section === k} key={k} onClick={() => B(k)}>
            {t(k)}
          </button>
        ))}
      </div>
      {section === "dash" ? (
        <div className="cards">
          {(admin
            ? ["shops", "active", "book"]
            : ["active", "book", ...(role === "owner" ? ["revenue"] : [])]
          ).map((k, i) => (
            <article className="info" key={k}>
              {t(k)}
              <h1>{(admin ? [6, 9, 12] : [2, 4, "£36"])[i]}</h1>
            </article>
          ))}
        </div>
      ) : section === "settings" || section === "bill" ? (
        <article className="info">
          <h2>{t("trial", cost())}</h2>
          <p>{t("intro", cost())}</p>
          {t("commission")}
        </article>
      ) : (
        catalog
          .filter((d) => (admin ? d.stock : d.pic === 0))
          .map((d) => (
            <article className="info" key={d.id}>
              {admin
                ? d.shop + " · " + t("pending")
                : t(d.key) + " · " + d.time}
            </article>
          ))
      )}
    </>
  );
}
