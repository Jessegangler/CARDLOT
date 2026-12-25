// "What Sabo watches" (issue 202, parts 2 and 3): every watch, grouped by job, with on or off, its number, whether
// it rings the bell (a notice once when first found), and where its figures come from. Shared by the business: any partner can change it, the accountant's login only reads, and each
// change shows in History. Only what Sabo can really watch has a switch; what it can't yet is listed below.

import { uses, usesFor, type Feature } from "../../lib/features";
import { useRef, useState } from "react";
import "../settings/settings.css";
import { payoutPlatforms } from "../bookkeeping/navigation";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { appLink, changeWatch, JOB_NAMES, loadWatches, type Job, type Watch } from "./saboWatchesApi";

const PLAN = "https://github.com/Jessegangler/CARDLOT/issues/153";
/** What Sabo can't watch yet: each needs an outside connection (#153). No switch, because it would do nothing. */
const NOT_YET: [string, Feature][] = [
  ["eBay auctions ending soon, and deal alerts", "ebay"],
  ["A buy check on asking prices at a show", "in_person"],
  ["Whatnot listings", "whatnot"],
];

interface Props {
  goTo: (link: object) => void;
  canChange: boolean;
}

export function SaboWatchesTab({ goTo, canChange }: Props) {
  const watches = useLoad(loadWatches);
  const save = useAction();
  const change = (watch: Watch, what: Partial<Watch>) => save.run(() => changeWatch(watch.key, what), watches.reload);

  if (!watches.data) return <div className="card">{watches.error || "Loading what Sabo watches…"}</div>;
  const jobs = Object.keys(JOB_NAMES) as Job[];
  const notYet = NOT_YET.filter(([, feature]) => uses(feature));
  const connections = payoutPlatforms().join(" or ");
  return (
    <>
      {save.error ? (
        <div role="alert" className="purchase-error">
          {save.error}
        </div>
      ) : null}
      {!canChange ? <div className="sabo-box-note">Your login can look but not change what Sabo watches.</div> : null}
      {jobs.map((job) => (
        <section key={job} className="card sabo-watches" aria-label={JOB_NAMES[job]}>
          <b className={`sabo-job sabo-job-${job}`}>{JOB_NAMES[job]}</b>
          {watches
            .data!.filter((watch) => watch.job === job && usesFor(watch.key))
            .map((watch) => (
              <WatchRow
                key={watch.key}
                watch={watch}
                busy={save.busy || !canChange || Boolean(watch.always_on)}
                change={(what) => change(watch, what)}
                open={() => goTo(appLink(watch.link))}
              />
            ))}
        </section>
      ))}
      {notYet.length ? (
        <section className="card sabo-watches" aria-label="Not yet">
          <b>What Sabo can't watch yet</b>
          <div className="sabo-box-note">
            These need a connection{connections ? ` to ${connections}` : ""} that isn't built yet, so there is nothing
            to switch on.{" "}
            <a href={PLAN} target="_blank" rel="noreferrer">
              See the plan
            </a>
          </div>
          <ul className="sabo-not-yet">
            {notYet.map(([item]) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

interface RowProps {
  watch: Watch;
  busy: boolean;
  change: (what: Partial<Watch>) => void;
  open: () => void;
}

function WatchRow({ watch, busy, change, open }: RowProps) {
  const [typed, setTyped] = useState(watch.number === null ? "" : String(watch.number));
  // Enter saves, and so does leaving the box. Without this, Enter and then leaving sends the number twice at once.
  const lastSent = useRef(watch.number);
  const saveNumber = () => {
    const number = Number(typed);
    if (!typed.trim() || !Number.isInteger(number) || number === lastSent.current) return;
    lastSent.current = number;
    change({ number });
  };
  return (
    <div className={watch.active ? "sabo-watch" : "sabo-watch off"}>
      <button
        className={watch.active ? "set-toggle on" : "set-toggle"}
        role="switch"
        aria-checked={watch.active}
        aria-label={watch.about}
        disabled={busy}
        onClick={() => change({ active: !watch.active })}
      >
        <span />
      </button>
      <div className="sabo-watch-text">
        <b>{watch.about}</b>
        <span>
          From {watch.source}.{" "}
          <button className="linkish" onClick={open}>
            Open
          </button>
        </span>
      </div>
      {watch.number !== null ? (
        <label className="sabo-watch-number">
          <input
            className="in"
            type="number"
            min={watch.number_min}
            max={watch.number_max}
            value={typed}
            disabled={busy || !watch.active}
            aria-label={`${watch.about}: ${watch.number_words}`}
            onChange={(e) => {
              lastSent.current = watch.number;
              setTyped(e.target.value);
            }}
            onBlur={saveNumber}
            onKeyDown={(e) => e.key === "Enter" && saveNumber()}
          />
          <span>{watch.number_words}</span>
        </label>
      ) : null}
      <label className="sabo-watch-bell" title="A notice under the bell when Sabo first finds it">
        <input
          type="checkbox"
          checked={watch.bell}
          disabled={busy || !watch.active}
          onChange={() => change({ bell: !watch.bell })}
        />
        Bell
      </label>
    </div>
  );
}
