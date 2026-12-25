// Sabo's box on its Overview (issue 202, part 2): what Sabo found, and what was done with Sabo. Real data only:
// the lines come from Sabo's checks on the server, and "Done with Sabo" from History.

import { uses } from "../../lib/features";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadHistory } from "../operations/history/historyApi";
import { serverTime } from "../../lib/serverTime";
import { can } from "../../lib/whoIsIn";
import { appLink, checkNow, JOB_NAMES, loadSuggestions, notNow, type Suggestion } from "./saboWatchesApi";

/** History's words for steps taken with Sabo (backend/cardlot/services/history.py). */
const DONE_WITH_SABO = "Listed on eBay";
const DONE_SHOWN = 5;

interface Props {
  /** Opens a page in the app, in the shape history links use. */
  goTo: (link: object) => void;
  openWatches: () => void;
  /** Whether they may do something with a suggestion, or only read it. */
  canChange: boolean;
}

export function SaboSuggestions({ goTo, openWatches, canChange }: Props) {
  const found = useLoad(loadSuggestions);
  const seesHistory = can("see_books") && uses("ebay"); // it only lists what went on eBay
  const done = useLoad(async () => (seesHistory ? loadHistory({ q: DONE_WITH_SABO }, DONE_SHOWN) : null));
  const act = useAction();
  const shown = found.data;

  const look = () => act.run(checkNow, found.reload);
  const putOff = (item: Suggestion) => act.run(() => notNow(item.id), found.reload);

  return (
    <section className="card sabo-box" aria-label="What Sabo found">
      <div className="sabo-box-head">
        <b>Suggested</b>
        <span className="sabo-box-when">
          {shown?.last_checked ? `Sabo last looked ${when(shown.last_checked)}` : "Sabo hasn't looked yet"}
        </span>
        {canChange ? (
          <button className="btn2" disabled={act.busy} onClick={look}>
            Look now
          </button>
        ) : null}
        <button className="btn2" onClick={openWatches}>
          Choose what Sabo watches
        </button>
      </div>
      {found.error || act.error ? (
        <div role="alert" className="purchase-error">
          {found.error || act.error}
        </div>
      ) : null}
      {!shown && found.loading ? <div className="sabo-box-note">Loading…</div> : null}
      {shown && shown.suggestions.length === 0 ? (
        <div className="sabo-box-note">Nothing needs you right now.</div>
      ) : null}
      {shown?.suggestions.map((item) => (
        <div key={item.id} className="sabo-line">
          <span className={`sabo-job sabo-job-${item.job}`}>{JOB_NAMES[item.job]}</span>
          <span className="sabo-line-text">{item.text}</span>
          <button className="btn" onClick={() => goTo(appLink(item.link))}>
            Open
          </button>
          {canChange && item.can_put_off !== false ? (
            <button className="btn2" disabled={act.busy} onClick={() => putOff(item)} title="Hide it for 7 days">
              Not now
            </button>
          ) : null}
        </div>
      ))}

      <b className="sabo-box-sub" hidden={!seesHistory}>
        Done with Sabo
      </b>
      {done.error ? <div className="sabo-box-note">{done.error}</div> : null}
      {done.data && done.data.events.length === 0 ? (
        <div className="sabo-box-note">Nothing done with Sabo yet. Cards listed on eBay through Sabo show here.</div>
      ) : null}
      {done.data?.events.map((event) => (
        <div key={event.id} className="sabo-line sabo-line-done">
          <span className="sabo-line-text">
            {event.who}: {event.text}
          </span>
          <span className="sabo-box-when">{event.ts}</span>
        </div>
      ))}
    </section>
  );
}

const WHEN: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };

function when(iso: string): string {
  return serverTime(iso).toLocaleString("en-US", WHEN);
}
