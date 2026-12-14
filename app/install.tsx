import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronRight, Smartphone } from "lucide-react";
import {
  asked,
  install,
  later,
  returning,
  way,
  type Way,
} from "../lib/install";
import { db } from "./account";

function useWay() {
  const [value, set] = useState<Way>(null);
  useEffect(() => {
    if (!db) return;
    const look = () => set(way());
    look();
    window.addEventListener("installer", look);
    return () => window.removeEventListener("installer", look);
  }, []);
  return value;
}
function Steps() {
  const t = useTranslations();
  return (
    <>
      <ol className="installSteps">
        {[1, 2, 3].map((n) => (
          <li key={n}>{t("installStep" + n)}</li>
        ))}
      </ol>
      <p>{t("installAgain")}</p>
    </>
  );
}
/** Offers the app on phones, once it is clearly useful, and takes no for an answer. */
export function InstallCard({ back = false }: { back?: boolean }) {
  const t = useTranslations(),
    how = useWay(),
    [open, setOpen] = useState(false);
  useEffect(() => {
    setOpen(
      !asked() &&
        (!back || returning()) &&
        matchMedia("(pointer: coarse)").matches,
    );
  }, [back, how]);
  if (!how || !open) return null;
  return (
    <section className="installCard" aria-labelledby="installTitle">
      <Smartphone aria-hidden="true" />
      <div>
        <h2 id="installTitle">{t("installTitle")}</h2>
        <p>{t("installText")}</p>
        {how === "iphone" && <Steps />}
        <div className="row">
          {how === "prompt" && (
            <button className="primary" onClick={install}>
              {t("installNow")}
            </button>
          )}
          <button
            onClick={() => {
              later();
              setOpen(false);
            }}
          >
            {t("notNow")}
          </button>
        </div>
      </div>
    </section>
  );
}
/** Always in the account menu, for people who said "not now" earlier. */
export function InstallLink() {
  const t = useTranslations(),
    how = useWay(),
    [open, setOpen] = useState(false);
  if (!how) return null;
  return (
    <>
      <button
        className="wide"
        aria-expanded={how === "iphone" ? open : undefined}
        onClick={() => (how === "prompt" ? install() : setOpen(!open))}
      >
        {t("installLink")}
        <ChevronRight />
      </button>
      {how === "iphone" && open && <Steps />}
    </>
  );
}
