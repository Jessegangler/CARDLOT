// Plan a Whatnot show (flowchart B3 A): pick the cards with a listed price, and how many low-value cards to give away.
// The plan stays in this browser until "Save the show"; then the stream is run from the Whatnot stream page.

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { useEscapeToClose } from "../../../lib/useEscape";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { todayLocal } from "../../performance/dateRange";
import { CardPicker } from "../cards/CardPicker";
import "../inventory.css";
import { loadLowValueCards } from "../lowValue/lowValueApi";
import { takeOutNote } from "../lowValue/lowValueLogic";
import { parseDollarsToCents } from "../purchase/purchaseLogic";
import { createShow } from "./whatnotApi";
import { loadDraft, storeDraft, type ShowDraft } from "./whatnotLogic";

export function WhatnotShowModal({ v }: ViewProps) {
  useEscapeToClose(v.closeWhatnot);
  const [draft, setDraft] = useState<ShowDraft>(
    () => loadDraft() ?? { name: "", date: todayLocal(), cards: [], giveawayCards: 0 },
  );
  const { busy, error, run } = useAction();
  const pool = useLoad(loadLowValueCards).data;
  const giveaways = pool ? takeOutNote(pool, draft.giveawayCards || null) : null;
  const unpriced = draft.cards.filter((card) => !parseDollarsToCents(card.listed));

  const update = (changed: Partial<ShowDraft>) => {
    const next = { ...draft, ...changed };
    setDraft(next);
    storeDraft(next);
  };
  const save = () =>
    run(async () => {
      await createShow(draft);
      storeDraft(null);
      v.closeWhatnot();
      v.openInventory("whatnot");
      v.inventoryChanged(`${draft.name.trim()} is saved. Run it from here when you go live.`);
    });

  return (
    <div className="purchase-overlay">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">Plan a Whatnot show</h2>
          <button className="btn2" onClick={v.closeWhatnot} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="purchase-grid">
          <label>
            <span className="lbl">Show *</span>
            <input
              className="in"
              value={draft.name}
              maxLength={120}
              onChange={(e) => update({ name: e.target.value })}
              placeholder="Wednesday night break"
            />
          </label>
          <label>
            <span className="lbl">Date *</span>
            <input className="in" type="date" value={draft.date} onChange={(e) => update({ date: e.target.value })} />
          </label>
        </div>

        <CardPicker
          label={`Cards for the show (${draft.cards.length}) *`}
          picked={draft.cards.map((card) => card.cardId)}
          onPick={({ id, serial, description, listed_price_cents: listed }) =>
            update({
              cards: [
                ...draft.cards,
                { cardId: id, serial, description, listed: listed ? (listed / 100).toFixed(2) : "" },
              ],
            })
          }
        />
        {draft.cards.map((card) => (
          <div key={card.cardId} className="purchase-card-row">
            <span className="purchase-card-name">
              {card.description}
              <span className="picked-card-note">{card.serial}</span>
            </span>
            <input
              className="in purchase-card-price"
              value={card.listed}
              onChange={(e) =>
                update({
                  cards: draft.cards.map((each) =>
                    each.cardId === card.cardId ? { ...each, listed: e.target.value } : each,
                  ),
                })
              }
              placeholder="Listed price"
              aria-label={`${card.serial} listed price`}
            />
            <button
              className="btn2"
              aria-label={`Remove ${card.serial}`}
              onClick={() => update({ cards: draft.cards.filter((each) => each.cardId !== card.cardId) })}
            >
              Remove
            </button>
          </div>
        ))}

        {pool && giveaways && (pool.cards > 0 || draft.giveawayCards > 0) ? (
          <div className="trade-section">
            <label>
              <span className="lbl">Low-value cards to give away</span>
              <input
                className="in"
                inputMode="numeric"
                value={draft.giveawayCards || ""}
                onChange={(e) => update({ giveawayCards: Number(e.target.value.replace(/\D/g, "")) })}
                placeholder="0"
              />
            </label>
            <div className={giveaways.ok || draft.giveawayCards === 0 ? "lbl" : "purchase-error"}>
              {giveaways.text || `${pool.cards.toLocaleString("en-US")} low-value cards left`}
              {giveaways.ok ? ", booked as advertising. Whatnot charges you the shipping on each giveaway." : ""}
            </div>
          </div>
        ) : null}

        {unpriced.length ? (
          <div className="lbl">Type a listed price for {unpriced.map((card) => card.serial).join(", ")}.</div>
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
          <button
            className="btn"
            disabled={!draft.name.trim() || !draft.date || !draft.cards.length || unpriced.length > 0 || busy}
            onClick={save}
          >
            {busy ? "Saving…" : "Save the show"}
          </button>
        </div>
      </div>
    </div>
  );
}
