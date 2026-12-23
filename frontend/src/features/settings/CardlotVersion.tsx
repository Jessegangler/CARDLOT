// The version of CARDLOT running, by date, and "A newer version of CARDLOT is ready" with what changed (#257).
// If the button can't be used, scripts\update-cardlot.bat does the same with a double-click.

import { useLoad } from "../bookkeeping/useLoad";
import { UpdateButton } from "../update/UpdateButton";
import { loadVersion, type Version } from "./versionApi";

const madeOn = (version: Version) =>
  new Date(version.date).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export function CardlotVersion({ canUpdate }: { canUpdate: boolean }) {
  const news = useLoad(loadVersion).data;
  if (!news?.running) return null;
  return (
    <section className="card set-card">
      <div>
        <b>CARDLOT version</b>
        <div className="set-about">You have the version of {madeOn(news.running)}.</div>
      </div>
      {news.newer && news.newest ? (
        <div>
          <div className="set-saved">A newer version of CARDLOT is ready: the version of {madeOn(news.newest)}.</div>
          {news.changes.length ? (
            <ul className="set-about">
              {news.changes.map((title) => (
                <li key={title}>{title}</li>
              ))}
            </ul>
          ) : null}
          {canUpdate ? <UpdateButton /> : null}
        </div>
      ) : null}
    </section>
  );
}
