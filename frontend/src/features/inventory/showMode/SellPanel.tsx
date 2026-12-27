// One buyer's sale: find the cards, type what the buyer pays for all of them, pick how, and "Sold". Everything works from
// the keyboard: Enter adds a card, Enter in the empty search box goes to the price, and Enter there sells.

import { accountsToBePaidInto, paymentName } from "../../../lib/moneyAccounts";
import { can } from "../../../lib/whoIsIn";
import { useEffect, useRef } from "react";
import { hasUsualFee } from "../../../lib/usualFees";
import { showTax, type TaxRule } from "../../../lib/salesTax";
import { cardLinkAtShow } from "../cards/cardLink";
import { CardPicker } from "../cards/CardPicker";
import { LiveOnEbayWarning } from "../cards/LiveOnEbayWarning";
import { ownerNote, splitNote } from "../consignment/consignmentLogic";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { NameBox } from "../suggest/FormBoxes";
import { PileForm } from "./PileForm";
import { checkSale, feeAtShow, isBelowCost, lineName, saleCard, usedUp, type Draft } from "./saleLogic";
import { SHOW_PAYMENT_LABELS, type ShowPayment } from "./showModeLogic";

const PAYMENTS: ShowPayment[] = ["show_cash", "venmo", "paypal", "zelle"];

interface SellPanelProps {
  draft: Draft;
  setDraft: (change: Partial<Draft>) => void;
  /** The sales tax where the show is. */
  tax: TaxRule;
  /** Sales on their way to the server: their cards can't be sold again. */
  onTheirWay?: Draft[];
  /** The buyer can see the screen. */
  hideCosts: boolean;
  setHideCosts?: (hide: boolean) => void;
  onSell: () => void;
  /** Correcting a sale that is in the books. */
  changing?: boolean;
  busy?: boolean;
}

/** Whose card it is and what they get. Nothing for our own. */
function ownerText(card: Draft["cards"][number], priceCents: number | null): string {
  const note = splitNote(card, priceCents);
  return note ? ` · ${note}` : "";
}

export function SellPanel(props: SellPanelProps) {
  const { draft, setDraft, tax, onTheirWay = [], hideCosts, setHideCosts, onSell, changing, busy } = props;
  const search = useRef<HTMLDivElement>(null);
  const total = useRef<HTMLInputElement>(null);
  // Ready to type for each new buyer.
  useEffect(() => search.current?.querySelector("input")?.focus(), [draft.id]);

  const { shares, totalCents, buyerPaysCents, problem } = checkSale(draft, tax);
  const isOnTop = tax.percent > 0 && tax.shows_include_tax === false;
  const handed = parseDollarsToCents(draft.handed);
  const sellOnEnter = (key: string) => {
    if (key === "Enter" && !problem && !busy) onSell();
  };
  const change = (index: number, paid: string) =>
    setDraft({ cards: draft.cards.map((card, at) => (at === index ? { ...card, paid } : card)) });

  return (
    <>
      <div ref={search}>
        <CardPicker
          label="Find a card"
          picked={usedUp([draft, ...onTheirWay])}
          onPick={(card) => setDraft({ cards: [...draft.cards, saleCard(card)] })}
          enterPicks
          hideCosts={hideCosts}
          onDone={() => total.current?.focus()}
        />
      </div>
      <PileForm
        soldCount={onTheirWay.length}
        onAdd={(card) => {
          setDraft({ cards: [...draft.cards, card] });
          total.current?.focus();
        }}
      />

      <label>
        <span className="lbl">
          {isOnTop ? "The price for everything, before sales tax" : "What the buyer pays, for everything"}
        </span>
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
      {isOnTop && totalCents > 0 ? (
        <div role="status">
          With {formatCents(buyerPaysCents - totalCents)} sales tax the buyer pays <b>{formatCents(buyerPaysCents)}</b>.
        </div>
      ) : null}

      {draft.cards.length ? (
        <div>
          <div className="show-mode-row show-mode-between">
            <span className="lbl">This buyer&apos;s cards ({draft.cards.length})</span>
            {setHideCosts && can("see_cost") ? (
              <button className="btn2" onClick={() => setHideCosts(!hideCosts)}>
                {hideCosts ? "Show costs" : "Hide costs"}
              </button>
            ) : null}
          </div>
          {draft.cards.map((card, index) => (
            <div key={`${card.id}-${index}`} className="show-mode-line">
              <span className="show-mode-what">
                <span
                  {...(card.id && card.serial
                    ? cardLinkAtShow({ id: card.id, title: card.description }, hideCosts)
                    : {})}
                >
                  {lineName(card)}
                </span>
                <small>
                  {card.serial || "From the low-value pile"}
                  {hideCosts ? null : ownerNote(card) || card.cost_cents === undefined ? (
                    ownerText(card, shares.length ? showTax(tax, shares[index]).priceCents : null)
                  ) : (
                    <span
                      className={shares.length && isBelowCost(card, shares[index], tax) ? "show-mode-loss" : undefined}
                    >
                      {` · cost ${formatCents(card.cost_cents)}`}
                      {shares.length && isBelowCost(card, shares[index], tax)
                        ? tax.percent
                          ? ", a loss after tax"
                          : ", a loss"
                        : ""}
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

      <LiveOnEbayWarning cardIds={draft.cards.flatMap((card) => card.id ?? [])} />

      <div className="show-mode-tabs" role="group" aria-label="How they paid">
        {[...PAYMENTS, ...accountsToBePaidInto()].map((each) => (
          <button
            key={each}
            className={draft.payment === each ? "btn show-mode-big" : "btn2 show-mode-big"}
            aria-pressed={draft.payment === each}
            onClick={() => setDraft({ payment: each, fee: null })}
          >
            {paymentName(each, SHOW_PAYMENT_LABELS)}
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
            {!handed || !buyerPaysCents
              ? ""
              : handed < buyerPaysCents
                ? `${formatCents(buyerPaysCents - handed)} short`
                : `Change ${formatCents(handed - buyerPaysCents)}`}
          </strong>
        </div>
      ) : null}

      {hasUsualFee(draft.payment) && !hideCosts ? (
        <label>
          <span className="lbl">Fee they keep</span>
          <input
            className="in"
            value={feeAtShow(draft, buyerPaysCents).text}
            onChange={(e) => setDraft({ fee: e.target.value })}
            inputMode="decimal"
          />
        </label>
      ) : null}

      <NameBox
        kind="buyer"
        value={draft.buyer}
        onChange={(buyer) => setDraft({ buyer })}
        placeholder="Buyer, only if you want it"
        ariaLabel="Buyer"
      />

      <button className="btn show-mode-big" disabled={problem !== "" || busy} onClick={onSell}>
        {changing ? "Save the change" : problem ? "Sold" : `Sold for ${formatCents(buyerPaysCents)}`}
      </button>
      {problem && draft.cards.length && (draft.total.trim() || draft.cards.some((card) => card.paid.trim())) ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
    </>
  );
}
