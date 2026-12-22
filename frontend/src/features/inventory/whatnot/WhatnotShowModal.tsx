// Whatnot show screen (flowchart B3 A). Before the show: pick the cards (by serial) with a listed price, then
// "Save the card list" (POST /api/whatnot/shows). After the show: mark each card Sold (winning price), No bids or
// Cancelled, pair two cards as a 2-for-1, and "Save results". An open show is picked up again from the server.
// The rules live in whatnotLogic.ts; the requests in whatnotApi.ts.

import { useEffect, useState } from "react";
import type { ViewProps } from "../../../app/types";
import { ApiError } from "../../../lib/apiClient";
import { useEscapeToClose } from "../../../lib/useEscape";
import "../inventory.css";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { useLoad } from "../../bookkeeping/useLoad";
import { loadLowValueCards, type LowValueCards } from "../lowValue/lowValueApi";
import { takeOutNote } from "../lowValue/lowValueLogic";
import { createShow, findCard, fromServer, loadOpenShows, saveResults } from "./whatnotApi";
import {
  NEXT_STEP_LABELS,
  loadWhatnotShow,
  storeWhatnotShow,
  summariseShow,
  type PlannedCard,
  type ShowResult,
  type WhatnotShow,
} from "./whatnotLogic";

const RESULTS: { value: ShowResult; label: string }[] = [
  { value: "sold", label: "Sold" },
  { value: "no_bids", label: "No bids" },
  { value: "cancelled", label: "Cancelled" },
];

function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function WhatnotShowModal({ v }: ViewProps) {
  useEscapeToClose(v.closeWhatnot);
  const [show, setShow] = useState<WhatnotShow>(
    () => loadWhatnotShow() ?? { id: null, name: "", date: todayLocal(), cards: [], giveawayCards: 0 },
  );
  const [serial, setSerial] = useState("");
  const [listed, setListed] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (next: WhatnotShow) => {
    setShow(next);
    storeWhatnotShow(next);
  };
  const saved = show.id !== null;
  const lowValue = useLoad(loadLowValueCards).data;
  const summary = summariseShow(show);

  // Nothing on this device: pick up a show whose card list is already saved and whose results are not in yet.
  useEffect(() => {
    if (show.id !== null || show.cards.length > 0) return;
    loadOpenShows().then(
      (open) => {
        if (open.length > 0) update(fromServer(open[0]));
      },
      () => undefined,
    );
    // Only when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    }
    setBusy(false);
  };
  const saveCardList = () =>
    run(async () => {
      update(fromServer(await createShow(show)));
    });
  const saveShowResults = () =>
    run(async () => {
      if (show.id === null) return;
      await saveResults(show.id, summary, show.giveawayCards, v.role === "approver");
      storeWhatnotShow(null);
      v.closeWhatnot();
      v.sayWhatnot(`Results saved: ${summary.soldCount} sold for ${formatCents(summary.soldTotalCents)}.`);
    });
  const changeCard = (cardId: number, change: Partial<PlannedCard>) =>
    update({ ...show, cards: show.cards.map((card) => (card.cardId === cardId ? { ...card, ...change } : card)) });

  const listedCents = parseDollarsToCents(listed);
  const addCard = () =>
    run(async () => {
      const found = await findCard(serial);
      if (show.cards.some((card) => card.cardId === found.id)) {
        throw new ApiError(`${found.serial} is already on this show.`, 0);
      }
      const planned: PlannedCard = {
        cardId: found.id,
        serial: found.serial,
        description: found.description,
        listedCents: listedCents ?? 0,
        timesShownBefore: found.times_shown,
        result: "pending",
        soldCents: 0,
        bundle: null,
      };
      update({ ...show, cards: [...show.cards, planned] });
      setSerial("");
      setListed("");
    });

  const removeCard = (cardId: number) =>
    update({ ...show, cards: show.cards.filter((card) => card.cardId !== cardId) });

  /** Pairs this card with the next unpaired sold card below it (or, failing that, above it), or unpairs it. */
  const toggleBundle = (card: PlannedCard) => {
    if (card.bundle !== null) {
      const bundle = card.bundle;
      update({ ...show, cards: show.cards.map((each) => (each.bundle === bundle ? { ...each, bundle: null } : each)) });
      return;
    }
    const index = show.cards.indexOf(card);
    const free = (each: PlannedCard) => each.cardId !== card.cardId && each.bundle === null && each.result === "sold";
    const partner = show.cards.slice(index + 1).find(free) ?? show.cards.slice(0, index).find(free);
    if (!partner) {
      setError("Mark the other card Sold first, then pair them.");
      return;
    }
    const bundle = Math.max(0, ...show.cards.map((each) => each.bundle ?? 0)) + 1;
    update({
      ...show,
      cards: show.cards.map((each) =>
        each.cardId === card.cardId || each.cardId === partner.cardId ? { ...each, bundle } : each,
      ),
    });
  };

  const outcomeOf = (cardId: number) => summary.outcomes.find((outcome) => outcome.cardId === cardId);

  return (
    <div className="purchase-overlay">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">Whatnot show</h2>
          <button className="btn2" onClick={v.closeWhatnot} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="purchase-grid">
          <label>
            <span className="lbl">Show *</span>
            <input
              className="in"
              value={show.name}
              onChange={(e) => update({ ...show, name: e.target.value })}
              disabled={saved}
              placeholder="Wednesday night break"
            />
          </label>
          <label>
            <span className="lbl">Date *</span>
            <input
              className="in"
              type="date"
              value={show.date}
              onChange={(e) => update({ ...show, date: e.target.value })}
              disabled={saved}
            />
          </label>
        </div>

        {saved ? null : (
          <>
            <div className="lbl">Add a card picked for the show</div>
            <div className="purchase-card-row">
              <input
                className="in purchase-card-name"
                value={serial}
                onChange={(e) => setSerial(e.target.value)}
                placeholder="Serial, e.g. CL-000412"
                aria-label="Serial"
              />
              <input
                className="in purchase-card-price"
                value={listed}
                onChange={(e) => setListed(e.target.value)}
                placeholder="Listed price"
                aria-label="Listed price"
              />
              <button className="btn2" disabled={serial.trim() === "" || !listedCents || busy} onClick={addCard}>
                Add
              </button>
            </div>
          </>
        )}

        <div className="lbl trade-section">{saved ? "After the show" : `Cards picked (${show.cards.length})`}</div>
        {show.cards.map((card) => {
          const outcome = outcomeOf(card.cardId);
          // In a 2-for-1 the price is typed once, on the first card of the pair.
          const firstInBundle = show.cards.find((each) => each.bundle === card.bundle);
          const bundleFollower = card.bundle !== null && firstInBundle !== card;
          return (
            <div key={card.cardId} className="whatnot-card">
              <div className="whatnot-card-head">
                <b>
                  {card.serial} {card.description}
                </b>
                <span className="lbl">Listed {formatCents(card.listedCents)}</span>
              </div>
              {saved ? (
                <div className="purchase-card-row">
                  {RESULTS.map((each) => (
                    <button
                      key={each.value}
                      className={card.result === each.value ? "btn" : "btn2"}
                      onClick={() => changeCard(card.cardId, { result: each.value, bundle: null })}
                    >
                      {each.label}
                    </button>
                  ))}
                  {card.result === "sold" && !bundleFollower ? (
                    <input
                      className="in purchase-card-price"
                      defaultValue={card.soldCents ? formatCents(card.soldCents) : ""}
                      onChange={(e) => changeCard(card.cardId, { soldCents: parseDollarsToCents(e.target.value) ?? 0 })}
                      placeholder={card.bundle !== null ? "2-for-1 price" : "Winning price"}
                      aria-label={`${card.serial} winning price`}
                    />
                  ) : null}
                  {card.result === "sold" ? (
                    <button className="btn2" onClick={() => toggleBundle(card)}>
                      {card.bundle !== null ? "Unpair 2-for-1" : "2-for-1"}
                    </button>
                  ) : null}
                </div>
              ) : (
                <button className="btn2" aria-label={`Remove ${card.serial}`} onClick={() => removeCard(card.cardId)}>
                  Remove
                </button>
              )}
              {outcome && saved && card.result === "sold" ? (
                <div className="lbl">
                  {card.bundle !== null ? `Share of the 2-for-1: ${formatCents(outcome.soldCents)}. ` : ""}
                  {NEXT_STEP_LABELS[outcome.nextStep]}
                </div>
              ) : outcome && saved && outcome.nextStep !== "unchanged" ? (
                <div className="lbl">{NEXT_STEP_LABELS[outcome.nextStep]}</div>
              ) : null}
            </div>
          );
        })}

        {lowValue && (lowValue.cards > 0 || show.giveawayCards > 0) ? (
          <GiveawayCount
            pool={lowValue}
            saved={saved}
            cards={show.giveawayCards}
            onChange={(giveawayCards) => update({ ...show, giveawayCards })}
          />
        ) : null}

        {saved ? (
          <>
            <div className="lbl trade-section">
              Sold {summary.soldCount} for {formatCents(summary.soldTotalCents)}
            </div>
            {summary.problems.map((problem) => (
              <div key={problem} role="alert" className="purchase-error">
                {problem}
              </div>
            ))}
          </>
        ) : null}
        {error ? (
          <div role="alert" className="purchase-error">
            {error}
          </div>
        ) : null}

        <div className="purchase-actions">
          <button className="btn2" onClick={v.closeWhatnot}>
            Close
          </button>
          {saved ? (
            <button className="btn" disabled={!summary.canSave || busy} onClick={saveShowResults}>
              {busy ? "Saving…" : "Save results"}
            </button>
          ) : (
            <button
              className="btn"
              disabled={show.name.trim() === "" || show.cards.length === 0 || busy}
              onClick={saveCardList}
            >
              {busy ? "Saving…" : "Save the card list"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface GiveawayCountProps {
  pool: LowValueCards;
  saved: boolean;
  cards: number;
  onChange: (cards: number) => void;
}

/** Low-value cards given to viewers: a plan before the show, and what really went out after it. */
function GiveawayCount({ pool, saved, cards, onChange }: GiveawayCountProps) {
  const note = takeOutNote(pool, cards || null);
  return (
    <div className="trade-section">
      <label>
        <span className="lbl">
          {saved ? "Low-value cards that really went out as giveaways" : "Low-value cards to give away"}
        </span>
        <input
          className="in"
          inputMode="numeric"
          value={cards || ""}
          onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, "")))}
          placeholder="0"
        />
      </label>
      <div className={note.ok || cards === 0 ? "lbl" : "purchase-error"}>
        {note.text || `${pool.cards.toLocaleString("en-US")} low-value cards left`}
        {note.ok ? ", booked as advertising. Whatnot charges you the shipping on each giveaway." : ""}
      </div>
    </div>
  );
}
