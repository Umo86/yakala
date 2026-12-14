import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import type { ComponentType } from "react";

function Waiting() {
  return (
    <p role="status" className="waiting">
      {useTranslations()("busy")}
    </p>
  );
}
function Lost() {
  const t = useTranslations();
  return (
    <div className="empty">
      <p role="alert">{t("screenLost")}</p>
      <button className="primary" onClick={() => location.reload()}>
        {t("refresh")}
      </button>
    </div>
  );
}
/** A screen that is only downloaded when someone opens it. */
export const screen = <P extends object>(
  load: () => Promise<ComponentType<P>>,
) =>
  dynamic<P>(
    () =>
      load().catch((): ComponentType<P> => {
        // After an update the old files are gone, so an open page needs the new version.
        const last = Number(sessionStorage.getItem("yakala-reload"));
        if (navigator.onLine && Date.now() - last > 60000) {
          sessionStorage.setItem("yakala-reload", String(Date.now()));
          location.reload();
        }
        return Lost;
      }),
    { ssr: false, loading: Waiting },
  );
