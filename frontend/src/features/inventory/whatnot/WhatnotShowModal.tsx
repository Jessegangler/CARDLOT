// Plan a Whatnot show (flowchart B3 A): pick the cards with a listed price, and how many low-value cards to give away.
// The plan is kept on the server as it's made, shared by the partners (#262, useSharedPlan.ts). "Save the show"
// makes it a show; then the stream is run from the Whatnot stream page.

import { cardLink } from "../cards/cardLink";
import type { ViewProps } from "../../../app/types";
import { LookOnly } from "../../../lib/LookOnly";
import { useEscapeToClose } from "../../../lib/useEscape";
import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { CardPicker } from "../cards/CardPicker";
import { LiveOnEbayWarning } from "../cards/LiveOnEbayWarning";
import "../inventory.css";
import { loadLowValueCards } from "../lowValue/lowValueApi";
import { takeOutNote } from "../lowValue/lowValueLogic";
import { parseDollarsToCents } from "../purchase/purchaseLogic";
import { createShow } from "./whatnotApi";
import { useSharedPlan, type PlanState } from "./useSharedPlan";
import type { ShowDraft } from "./whatnotLogic";

export function WhatnotShowModal({ v }: ViewProps) {
  useEscapeToClose(v.closeWhatnot);
  const plan = useSharedPlan();
  if (!plan.draft) {
    return (
      <div className="purchase-overlay">
        <div className="card purchase-card">{plan.error || "Loading the plan…"}</div>
      </div>
    );
  }
  return <PlanForm v={v} plan={plan} draft={plan.draft} />;
}

function PlanForm({ v, plan, draft }: { v: ViewProps["v"]; plan: PlanState; draft: ShowDraft }) {
  const mayOnlyLook = !can("sell");
  const nothingPlanned = mayOnlyLook && !plan.error && !draft.name && !draft.cards.length;
  const { busy, error, run } = useAction();
  const pool = useLoad(loadLowValueCards).data;
  const giveaways = pool ? takeOutNote(pool, draft.giveawayCards || null) : null;
  const unpriced = draft.cards.filter((card) => !parseDollarsToCents(card.listed));
  const goneCards = draft.cards.filter((card) => plan.gone[card.cardId]);
  const { update } = plan;
  const save = () =>
    run(async () => {
      await createShow(draft);
      await plan.finish();
      v.closeWhatnot();
      v.openInventory("whatnot");
      v.inventoryChanged(`${draft.name.trim()} is saved. Run it from here when you go live.`);
    });

  return (
    <div className="purchase-overlay">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">{mayOnlyLook ? "The Whatnot show being planned" : "Plan a Whatnot show"}</h2>
          <button className="btn2" onClick={v.closeWhatnot} aria-label="Close">
            ✕
          </button>
        </div>
        {nothingPlanned ? <p>No show is being planned right now.</p> : null}
        {nothingPlanned ? null : (
          <LookOnly when={mayOnlyLook}>
            {plan.changedMeanwhile ? (
              <div role="alert" className="purchase-error">
                {plan.changedMeanwhile}{" "}
                <button className="btn2" onClick={plan.loadLatest}>
                  Load the latest
                </button>
              </div>
            ) : null}
            {plan.olderHere ? (
              <div className="trade-section">
                <div>
                  This computer also has a plan from before plans were shared: {plan.olderHere.name || "no name"}, with{" "}
                  {plan.olderHere.cards.length} card{plan.olderHere.cards.length === 1 ? "" : "s"}. Which one should
                  stay?
                </div>
                <div className="purchase-actions">
                  <button className="btn2" onClick={plan.keepShared}>
                    Keep the shared plan
                  </button>
                  <button className="btn2" onClick={plan.takeOlderHere}>
                    Use this computer&apos;s plan
                  </button>
                </div>
              </div>
            ) : null}
            <div className="purchase-grid">
              <label>
                <span className="lbl">Show *</span>
                <input
                  className="in"
                  value={draft.name}
                  maxLength={120}
                  onChange={(e) => update({ name: e.target.value })}
                  placeholder="Name of the show"
                />
              </label>
              <label>
                <span className="lbl">Date *</span>
                <input
                  className="in"
                  type="date"
                  value={draft.date}
                  onChange={(e) => update({ date: e.target.value })}
                />
              </label>
            </div>

            <CardPicker
              label={`Cards for the show (${draft.cards.length})`}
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
                  <span {...cardLink({ id: card.cardId, title: card.description })}>{card.description}</span>
                  <span className="picked-card-note">{card.serial}</span>
                  {plan.gone[card.cardId] ? (
                    <span className="purchase-error">
                      {" "}
                      {goneWords(plan.gone[card.cardId])} since it was picked: remove it
                    </span>
                  ) : null}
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

            {pool && pool.cards > 0 && !draft.cards.length ? (
              <div className="lbl">
                Only selling low-value cards by count? Then save the show without cards, and sell from the pile on the
                stream.
              </div>
            ) : null}
            <LiveOnEbayWarning cardIds={draft.cards.map((card) => card.cardId)} />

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

            {unpriced.length && !mayOnlyLook ? (
              <div className="lbl">Type a listed price for {unpriced.map((card) => card.serial).join(", ")}.</div>
            ) : null}
          </LookOnly>
        )}
        {error || plan.error ? (
          <div role="alert" className="purchase-error">
            {error || plan.error}
          </div>
        ) : null}
        <div className="purchase-actions">
          <button className="btn2" onClick={v.closeWhatnot}>
            Close
          </button>
          <button
            className="btn"
            hidden={mayOnlyLook}
            disabled={
              !draft.name.trim() ||
              !draft.date ||
              !(draft.cards.length || pool?.cards) ||
              unpriced.length > 0 ||
              goneCards.length > 0 ||
              Boolean(plan.changedMeanwhile) ||
              busy
            }
            onClick={save}
          >
            {busy ? "Saving…" : "Save the show"}
          </button>
        </div>
      </div>
    </div>
  );
}

const GONE_WORDS: Record<string, string> = {
  sold: "Sold",
  at_grader: "At the grader",
  lost: "Lost",
  Deleted: "Deleted",
};

function goneWords(status: string): string {
  return GONE_WORDS[status] ?? status;
}
