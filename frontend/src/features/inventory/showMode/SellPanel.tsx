// One buyer's sale: find the cards, type what the buyer pays for all of them, pick how, and "Sold". Everything works from
// the keyboard: Enter adds a card, Enter in the empty search box goes to the price, and Enter there sells.

import { useEffect, useRef } from "react";
import { CardPicker } from "../cards/CardPicker";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { PileForm } from "./PileForm";
import { checkSale, isBelowCost, lineName, saleCard, usedUp } from "./saleLogic";
import { SHOW_PAYMENT_LABELS, type ShowPayment } from "./showModeLogic";
import type { Sales } from "./useSales";

const PAYMENTS: ShowPayment[] = ["show_cash", "venmo", "paypal", "zelle"];

export function SellPanel({ sales }: { sales: Sales }) {
  const { draft, setDraft, hideCosts } = sales;
  const search = useRef<HTMLDivElement>(null);
  const total = useRef<HTMLInputElement>(null);
  // Ready to type for each new buyer.
  useEffect(() => search.current?.querySelector("input")?.focus(), [draft.id]);

  const { shares, totalCents, problem } = checkSale(draft);
  const handed = parseDollarsToCents(draft.handed);
  const sellOnEnter = (key: string) => {
    if (key === "Enter" && !problem) sales.sell();
  };
  const change = (index: number, paid: string) =>
    setDraft({ cards: draft.cards.map((card, at) => (at === index ? { ...card, paid } : card)) });

  return (
    <>
      <div ref={search}>
        <CardPicker
          label="Find a card"
          picked={usedUp([draft, ...sales.waiting.map((sale) => sale.draft)])}
          onPick={(card) => setDraft({ cards: [...draft.cards, saleCard(card)] })}
          enterPicks
          hideCosts={hideCosts}
          onDone={() => total.current?.focus()}
        />
      </div>
      <PileForm
        soldCount={sales.waiting.length}
        onAdd={(card) => {
          setDraft({ cards: [...draft.cards, card] });
          total.current?.focus();
        }}
      />

      <label>
        <span className="lbl">What the buyer pays, for everything</span>
        <input
          ref={total}
          className="in show-mode-total"
          value={draft.total}
          onChange={(e) => setDraft({ total: e.target.value })}
          onKeyDown={(e) => sellOnEnter(e.key)}
          placeholder="$0.00"
          inputMode="decimal"
        />
      </label>

      {draft.cards.length ? (
        <div>
          <div className="show-mode-row show-mode-between">
            <span className="lbl">This buyer&apos;s cards ({draft.cards.length})</span>
            <button className="btn2" onClick={() => sales.setHideCosts(!hideCosts)}>
              {hideCosts ? "Show costs" : "Hide costs"}
            </button>
          </div>
          {draft.cards.map((card, index) => (
            <div key={`${card.id}-${index}`} className="show-mode-line">
              <span className="show-mode-what">
                {lineName(card)}
                <small>
                  {card.serial || "From the low-value pile"}
                  {hideCosts ? null : (
                    <span className={shares.length && isBelowCost(card, shares[index]) ? "show-mode-loss" : undefined}>
                      {` · cost ${formatCents(card.cost_cents)}`}
                      {shares.length && isBelowCost(card, shares[index]) ? ", a loss after tax" : ""}
                    </span>
                  )}
                  {card.listed ? <b> · Marked Listed. Check eBay.</b> : null}
                </small>
              </span>
              <input
                className="in show-mode-price"
                value={card.paid}
                onChange={(e) => change(index, e.target.value)}
                onKeyDown={(e) => sellOnEnter(e.key)}
                placeholder={shares.length ? formatCents(shares[index]) : "Price"}
                inputMode="decimal"
                aria-label={`Price of ${card.serial || lineName(card)}`}
              />
              <button
                className="btn2"
                aria-label={`Take out ${card.serial || lineName(card)}`}
                onClick={() => setDraft({ cards: draft.cards.filter((_, at) => at !== index) })}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <div className="show-mode-tabs" role="group" aria-label="How they paid">
        {PAYMENTS.map((each) => (
          <button
            key={each}
            className={draft.payment === each ? "btn show-mode-big" : "btn2 show-mode-big"}
            aria-pressed={draft.payment === each}
            onClick={() => setDraft({ payment: each })}
          >
            {SHOW_PAYMENT_LABELS[each]}
          </button>
        ))}
      </div>

      {draft.payment === "show_cash" ? (
        <div className="show-mode-row show-mode-between">
          <input
            className="in"
            value={draft.handed}
            onChange={(e) => setDraft({ handed: e.target.value })}
            onKeyDown={(e) => sellOnEnter(e.key)}
            placeholder="Cash they hand over"
            inputMode="decimal"
            aria-label="Cash they hand over"
          />
          <strong className="show-mode-change" role="status">
            {!handed || !totalCents
              ? ""
              : handed < totalCents
                ? `${formatCents(totalCents - handed)} short`
                : `Change ${formatCents(handed - totalCents)}`}
          </strong>
        </div>
      ) : null}

      <button className="btn show-mode-big" disabled={problem !== ""} onClick={sales.sell}>
        {problem ? "Sold" : `Sold for ${formatCents(totalCents)}`}
      </button>
      {problem && draft.cards.length && (draft.total.trim() || draft.cards.some((card) => card.paid.trim())) ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
    </>
  );
}
