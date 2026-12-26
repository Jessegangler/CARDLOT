/**
 * Buy check (#153): at a show table, whether their price is a good one. It goes by our own sales away from eBay, because
 * eBay's prices may not be used for advice (#265). It saves nothing.
 */

import { useState, type FormEvent } from "react";
import { uses } from "../../lib/features";
import { can } from "../../lib/whoIsIn";
import { useAction } from "../bookkeeping/useLoad";
import { SeeOnEbay } from "../inventory/cards/SeeOnEbay";
import { formatCents, parseDollarsToCents } from "../inventory/purchase/purchaseLogic";
import { checkBuy, saleWords, type BuyCheck } from "./tablePricesApi";

export function BuyCheckTab() {
  const [title, setTitle] = useState("");
  const [asked, setAsked] = useState("");
  const [answer, setAnswer] = useState<BuyCheck | null>(null);
  const { busy, error, run } = useAction();
  const askedCents = parseDollarsToCents(asked);

  const check = (e: FormEvent) => {
    e.preventDefault();
    if (askedCents) void run(async () => setAnswer(await checkBuy(title.trim(), askedCents)));
  };
  /** An answer is only about what was asked. */
  const change = (set: (text: string) => void) => (text: string) => {
    set(text);
    setAnswer(null);
  };

  return (
    <div className="sbSec">
      <div className="sbWhat">
        Tell Sabo the card and what they are asking. She says buy, pass, or what to offer instead, going by what we sold
        the same card for in the last 180 days.
      </div>
      {can("buy") ? (
        <form className="card buy-check" onSubmit={check}>
          <label className="buy-check-title">
            <span className="lbl">Card</span>
            <input
              className="in"
              maxLength={255}
              placeholder="Year, set, player, number, grade"
              value={title}
              onChange={(e) => change(setTitle)(e.target.value)}
            />
          </label>
          <label>
            <span className="lbl">They ask</span>
            <input
              className="in"
              inputMode="decimal"
              placeholder="$"
              value={asked}
              onChange={(e) => change(setAsked)(e.target.value)}
            />
          </label>
          <button className="btn" disabled={busy || !title.trim() || !askedCents}>
            {busy ? "Checking…" : "Check"}
          </button>
        </form>
      ) : (
        <div className="sbWhat">Your login can't buy cards.</div>
      )}
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      <div role="status">{answer ? <Answer answer={answer} /> : null}</div>
    </div>
  );
}

function Answer({ answer }: { answer: BuyCheck }) {
  const { own_sale: sale, most_to_pay_cents: most } = answer;
  return (
    <div className="card buy-check-answer">
      <b className="buy-check-verdict">{verdictWords(answer)}</b>
      {sale && most !== null ? (
        <p>
          We sold this card for {saleWords(sale)}. After 15% for fees, 30% for us and 75¢ for supplies, the most to pay
          is {formatCents(most)}.
        </p>
      ) : (
        <p>
          {answer.title_too_vague
            ? "Add at least the year and the player, so Sabo compares with the right card."
            : "We haven't sold this card away from eBay in the last 180 days, so Sabo gives no advice."}
        </p>
      )}
      {uses("ebay") ? (
        <p>
          <SeeOnEbay forSale={answer.listed_search_url} sold={answer.sold_search_url} />
        </p>
      ) : null}
    </div>
  );
}

function verdictWords({ verdict, most_to_pay_cents: most }: BuyCheck): string {
  if (verdict === "buy") return "Buy";
  if (verdict === "counter") return `Offer ${formatCents(most ?? 0)}`;
  return verdict === "pass" ? "Pass" : "No sale to go by";
}
