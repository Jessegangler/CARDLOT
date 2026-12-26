// The page of one card show: planned, running or finished. It is on the server, so any device shows the same, and it
// looks for others' changes every few seconds.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ViewProps } from "../../app/types";
import { ApiError, isLost } from "../../lib/apiClient";
import { can } from "../../lib/whoIsIn";
import { useAction } from "../bookkeeping/useLoad";
import { forgetStock, keepStock } from "../inventory/cards/stockAtShow";
import { parseDollarsToCents } from "../inventory/purchase/purchaseLogic";
import type { OpenShow } from "../inventory/showMode/showModeLogic";
import { dayLabel } from "../performance/dateRange";
import { changePlan, dropPlan, loadShow, startShow } from "./eventsApi";
import { FinishedShow } from "./FinishedShow";
import { PlanForm } from "./PlanForm";
import { RunningShow } from "./RunningShow";
import { ShowTaxPlace } from "./ShowTaxPlace";

const LOOK_AGAIN_MS = 5000;
const STOCK_AGAIN_MS = 5 * 60 * 1000;

/** Sends a change, shows the server's answer, and gives it back. */
export type Update = (send: () => Promise<OpenShow>) => Promise<OpenShow>;

export function CardShowPage({ v, showId }: ViewProps & { showId: number }) {
  const [show, setShow] = useState<OpenShow | null>(null);
  const [loadError, setLoadError] = useState("");
  const [offline, setOffline] = useState(false);
  // Counts our own changes, so an answer asked for before one doesn't put the old show back.
  const changes = useRef(0);

  const look = useCallback(async () => {
    const asked = changes.current;
    const found = await loadShow(showId);
    setOffline(false);
    if (asked === changes.current) setShow(found);
  }, [showId]);
  useEffect(() => {
    const noteLost = (problem: unknown) => {
      if (problem instanceof ApiError && isLost(problem.status)) setOffline(true);
    };
    // Shown only while there is nothing on screen: later misses are made up for by the next look.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state is set once the server answers
    look().catch((problem: unknown) => setLoadError(problem instanceof Error ? problem.message : "Could not load."));
    const timer = setInterval(() => document.hidden || look().catch(noteLost), LOOK_AGAIN_MS);
    // The moment the hotspot is back, without waiting for the next look.
    const back = () => void look().catch(noteLost);
    window.addEventListener("online", back);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", back);
    };
  }, [look]);
  const isOpen = show?.state === "open";
  useEffect(() => {
    if (!isOpen) return;
    const refresh = () => void keepStock();
    refresh();
    const timer = setInterval(() => document.hidden || refresh(), STOCK_AGAIN_MS);
    return () => {
      clearInterval(timer);
      forgetStock();
    };
  }, [isOpen]);
  const update = useCallback<Update>(async (send) => {
    changes.current += 1;
    const saved = await send().catch((problem: unknown) => {
      if (problem instanceof ApiError && isLost(problem.status)) setOffline(true);
      throw problem;
    });
    changes.current += 1;
    setShow(saved);
    setOffline(false);
    return saved;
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
            hidden={!can("keep_books")}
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
      {show && show.state !== "done" ? <ShowTaxPlace show={show} update={update} /> : null}
      {show?.state === "planned" ? <PlannedShow v={v} show={show} update={update} /> : null}
      {show?.state === "open" ? <RunningShow v={v} show={show} update={update} offline={offline} /> : null}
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
  if (!can("sell")) return <section className="card">This show hasn&apos;t started yet.</section>;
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
        <button
          type="button"
          className="btn2 show-mode-big"
          disabled={busy}
          onClick={() => void run(() => update(() => startShow(show.id, null)))}
        >
          Just shopping, no cash box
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
