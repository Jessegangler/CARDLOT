// The version of CARDLOT running, by date, and "A newer version of CARDLOT is ready" with what changed (#257).
// For now updating is a double-click on scripts\update-cardlot.bat on the PC; the button in the app comes later.

import { useLoad } from "../bookkeeping/useLoad";
import { loadVersion, type Version } from "./versionApi";

const UPDATE_SCRIPT = "update-cardlot";

const madeOn = (version: Version) =>
  new Date(version.date).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export function CardlotVersion() {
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
          <div className="set-about">
            To get it, double-click {UPDATE_SCRIPT} in the scripts folder of CARDLOT on this PC. It saves a backup
            first, closes CARDLOT, updates it and opens it again. It takes a few minutes, and your cards and books stay
            as they are. If anything goes wrong, the version you have now comes back.
          </div>
        </div>
      ) : null}
    </section>
  );
}
