// The page of one card show: planned, running or finished. It is on the server, so any device shows the same, and it
// looks for others' changes every few seconds.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ViewProps } from "../../app/types";
import { useAction } from "../bookkeeping/useLoad";
import { parseDollarsToCents } from "../inventory/purchase/purchaseLogic";
import type { OpenShow } from "../inventory/showMode/showModeLogic";
import { dayLabel } from "../performance/dateRange";
import { changePlan, dropPlan, loadShow, startShow } from "./eventsApi";
import { FinishedShow } from "./FinishedShow";
import { PlanForm } from "./PlanForm";
import { RunningShow } from "./RunningShow";

const LOOK_AGAIN_MS = 5000;

/** Sends a change and shows the server's answer. */
export type Update = (send: () => Promise<OpenShow>) => Promise<void>;

export function CardShowPage({ v, showId }: ViewProps & { showId: number }) {
  const [show, setShow] = useState<OpenShow | null>(null);
  const [loadError, setLoadError] = useState("");
  // Counts our own changes, so an answer asked for before one doesn't put the old show back.
  const changes = useRef(0);

  const look = useCallback(async () => {
    const asked = changes.current;
    const found = await loadShow(showId);
    if (asked === changes.current) setShow(found);
  }, [showId]);
  useEffect(() => {
    // Shown only while there is nothing on screen: later misses are made up for by the next look.
    look().catch((problem: unknown) => setLoadError(problem instanceof Error ? problem.message : "Could not load."));
    const timer = setInterval(() => document.hidden || look().catch(() => undefined), LOOK_AGAIN_MS);
    return () => clearInterval(timer);
  }, [look]);
  const update = useCallback<Update>(async (send) => {
    changes.current += 1;
    const saved = await send();
    changes.current += 1;
    setShow(saved);
  }, []);

  return (
    <div className={show?.state === "open" ? "show-mode show-mode-open" : "show-mode"}>
      <div className="show-mode-top">
        <div>
          <button className="btn2" onClick={() => v.openEvents("all")}>
            ← All events
          </button>
          <h1 className="h2">{show?.name ?? "Card show"}</h1>
          {show ? (
            <div className="lbl">{[dayLabel(show.show_date, true), show.place].filter(Boolean).join(" · ")}</div>
          ) : null}
        </div>
        {show ? (
          <button
            className="btn2"
            onClick={v.openShowCash}
            title="Take cash out of the bank for a show, or put it back"
          >
            Show cash
          </button>
        ) : null}
      </div>
      {!show ? (
        <div role={loadError ? "alert" : undefined} className={loadError ? "purchase-error" : "lbl"}>
          {loadError || "Loading…"}
        </div>
      ) : null}
      {show?.state === "planned" ? <PlannedShow v={v} show={show} update={update} /> : null}
      {show?.state === "open" ? <RunningShow v={v} show={show} update={update} look={look} /> : null}
      {show?.state === "done" ? <FinishedShow v={v} show={show} update={update} /> : null}
    </div>
  );
}

function PlannedShow({ v, show, update }: ViewProps & { show: OpenShow; update: Update }) {
  const [cash, setCash] = useState("");
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { busy, error, run } = useAction();
  const cents = parseDollarsToCents(cash);
  if (editing) {
    return (
      <PlanForm
        plan={show}
        save="Save"
        onSave={async (plan) => {
          await update(() => changePlan(show.id, plan));
          setEditing(false);
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }
  return (
    <>
      <form
        className="events-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (cents !== null) void run(() => update(() => startShow(show.id, cents)));
        }}
      >
        <label>
          <span className="lbl">Cash in the box now *</span>
          <input
            className="in show-mode-total"
            value={cash}
            onChange={(e) => setCash(e.target.value)}
            placeholder="$0.00"
            inputMode="decimal"
          />
        </label>
        <div className="lbl">Take the cash out of the bank first, with Show cash.</div>
        <button className="btn show-mode-big" disabled={busy || cents === null || cents < 0}>
          Start the show
        </button>
      </form>
      <div className="show-mode-row">
        <button className="btn2" onClick={() => setEditing(true)}>
          Change name, date or place
        </button>
        <button
          className="btn2"
          disabled={busy}
          onClick={() =>
            deleting
              ? void run(
                  () => dropPlan(show.id),
                  () => v.openEvents("all"),
                )
              : setDeleting(true)
          }
        >
          {deleting ? "Really delete it?" : "Delete this event"}
        </button>
      </div>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
    </>
  );
}
