// One sale: its cards, what became of each, and the buttons for what can still go wrong with it.

import { useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { useAction } from "../../bookkeeping/useLoad";
import { todayLocal } from "../../performance/dateRange";
import { channelName } from "../../performance/purchases/purchasesLogic";
import { cardLink } from "../cards/cardLink";
import { formatCents } from "../purchase/purchaseLogic";
import { RefundForm } from "./RefundForm";
import { leftToRefund, openItems, openPileItems } from "./refundLogic";
import {
  postPileReturned,
  postReturn,
  type SaleRecord,
  type SaleRecordItem,
  type SaleRecordPileItem,
} from "./returnsApi";

interface SaleCardProps {
  sale: SaleRecord;
  items: SaleRecordItem[];
  /** Left out where only the cards that are waited for are listed. */
  pileItems?: SaleRecordPileItem[];
  canPost: boolean;
  onSaved: (message: string) => void;
}

function outcomeOf(item: SaleRecordItem): string {
  if (item.waiting) return "Refunded, not back yet";
  if (item.outcome === "cancelled") return "Cancelled, back in stock";
  if (item.outcome === "returned") return "Came back, in stock";
  if (item.outcome === "lost_or_refunded") return "Lost / gone";
  return item.refunded_cents > 0 ? `Sold, ${formatCents(item.refunded_cents)} refunded` : "Sold";
}

function pileOutcome(item: SaleRecordPileItem): string {
  const refunded = item.refunded_cents > 0 ? `, ${formatCents(item.refunded_cents)} refunded` : "";
  if (item.returned === item.count) return `All back in the pile${refunded}`;
  return `Sold${item.returned ? `, ${item.returned} came back` : ""}${refunded}`;
}

export function SaleCard({ sale, items, pileItems = [], canPost, onSaved }: SaleCardProps) {
  const [refunding, setRefunding] = useState(false);
  const refundable =
    sale.can_refund &&
    (openItems(sale).some((item) => leftToRefund(item) > 0) ||
      openPileItems(sale).length > 0 ||
      sale.shipping_refunded_cents < sale.shipping_cents);
  const saved = (message: string) => {
    setRefunding(false);
    onSaved(message);
  };
  return (
    <div className="returns-sale">
      <div className="returns-sale-head">
        <span>
          <b>{sale.reference || `Order ${sale.order_number}`}</b>{" "}
          <span className="low-value-intro">
            {channelName(sale.channel)} · {sale.sale_date}
          </span>
        </span>
        {refundable && !refunding ? (
          <button className="btn2" hidden={!can("refund")} onClick={() => setRefunding(true)}>
            Refund or cancel
          </button>
        ) : null}
      </div>
      {items.map((item) => (
        <div key={item.id} className="returns-item">
          <span className="returns-item-name" {...cardLink({ id: item.card_id, title: item.description })}>
            <span className="card-table-serial">{item.serial}</span> {item.description}
          </span>
          <span>{formatCents(item.price_cents)}</span>
          <span className={item.waiting ? "chip returns-waiting" : "chip"}>{outcomeOf(item)}</span>
          {sale.channel === "consignment" ? (
            item.outcome === "sold" ? (
              <span className="low-value-intro">
                A seller sold it for you. If it comes back, reverse the sale under Bookkeeping, Account transactions.
              </span>
            ) : null
          ) : item.waiting || (item.outcome === "sold" && !sale.can_refund) ? (
            <ReturnButtons item={item} canPost={canPost} onSaved={saved} />
          ) : null}
        </div>
      ))}
      {pileItems.map((item) => (
        <div key={`pile-${item.id}`} className="returns-item">
          <span className="returns-item-name">
            {item.count.toLocaleString("en-US")} × {item.description}
          </span>
          <span>{formatCents(item.price_cents)}</span>
          <span className="chip">{pileOutcome(item)}</span>
          {sale.channel === "ebay" && item.returned < item.count ? (
            <PileReturn item={item} canPost={canPost} onSaved={saved} />
          ) : null}
        </div>
      ))}
      {refunding ? (
        <RefundForm sale={sale} canPost={canPost} onSaved={saved} onClose={() => setRefunding(false)} />
      ) : null}
    </div>
  );
}

function PileReturn({
  item,
  canPost,
  onSaved,
}: Pick<SaleCardProps, "canPost" | "onSaved"> & { item: SaleRecordPileItem }) {
  const left = item.count - item.returned;
  const [count, setCount] = useState("");
  const { busy, error, run } = useAction();
  const cards = Number(count);
  const save = () =>
    run(async () => {
      await postPileReturned(item.id, cards, todayLocal(), canPost);
      onSaved(
        `${cards.toLocaleString("en-US")} × ${item.description} back in the pile.` +
          (canPost ? "" : " The approver posts their cost."),
      );
    });
  return (
    <span className="returns-buttons" hidden={!can("refund")}>
      <input
        className="in"
        inputMode="numeric"
        aria-label={`How many of ${item.description} came back`}
        placeholder={`Of ${left.toLocaleString("en-US")}`}
        value={count}
        onChange={(e) => setCount(e.target.value)}
      />
      <button
        className="btn2"
        disabled={busy || !Number.isInteger(cards) || cards < 1 || cards > left}
        onClick={() => void save()}
      >
        {busy ? "Saving…" : "Put them back"}
      </button>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
    </span>
  );
}

type Answer = "back" | "gone" | null;

function ReturnButtons({
  item,
  canPost,
  onSaved,
}: Pick<SaleCardProps, "canPost" | "onSaved"> & { item: SaleRecordItem }) {
  const [asking, setAsking] = useState<Answer>(null);
  const { busy, error, run } = useAction();
  if (asking === null) {
    return (
      <span className="returns-buttons" hidden={!can("refund")}>
        <button className="btn2" onClick={() => setAsking("back")}>
          Card is back
        </button>
        <button className="btn2" onClick={() => setAsking("gone")}>
          Damaged or never came back
        </button>
      </span>
    );
  }
  const isBack = asking === "back";
  const save = () =>
    run(async () => {
      await postReturn(item.id, isBack, todayLocal(), canPost);
      onSaved(
        isBack
          ? `${item.serial} is back in stock, on Hold.${canPost ? "" : " The approver posts its cost."}`
          : `${item.serial} is marked Lost / gone.`,
      );
    });
  return (
    <div className="returns-confirm">
      <span>
        {isBack
          ? `Put it back in stock today, with its cost of ${formatCents(item.cost_cents)}? There is no undo button.`
          : "Mark it Lost / gone? Its cost stays in Cost of Goods Sold. There is no undo button."}
      </span>
      <button className="btn" disabled={busy} onClick={save}>
        {busy ? "Saving…" : isBack ? "Yes, it's back" : "Yes, it's gone"}
      </button>
      <button className="btn2" disabled={busy} onClick={() => setAsking(null)}>
        No
      </button>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
    </div>
  );
}
