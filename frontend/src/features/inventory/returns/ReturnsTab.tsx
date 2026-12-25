// Returns and lost cards (flowchart B5): refund a sale, say when a refunded card is back, and write off a card that is
// lost or damaged. The server's rules are in services/problems.py.

import { uses } from "../../../lib/features";
import { useState, type FormEvent } from "react";
import type { ViewProps } from "../../../app/types";
import { can } from "../../../lib/whoIsIn";
import { useLoad } from "../../bookkeeping/useLoad";
import { useCardSaved } from "../cards/cardLink";
import "../inventory.css";
import "../lowValue/lowValue.css";
import { findSales, loadWaitingSales, type SaleRecord } from "./returnsApi";
import "./returns.css";
import { LostCards } from "./LostCards";
import { SaleCard } from "./SaleCard";
import { WriteOffForm } from "./WriteOffForm";

export function ReturnsTab({ v }: ViewProps) {
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const [writingOff, setWritingOff] = useState(false);
  // The sales to refund come from the books.
  const canFind = can("see_books");
  const waiting = useLoad(async () => (canFind ? loadWaitingSales() : null));
  const found = useLoad(async () => (canFind ? findSales(search) : null), search);
  useCardSaved(() => {
    waiting.reload();
    found.reload();
  });
  const canPost = v.canPost;

  const saved = (message: string) => {
    setWritingOff(false);
    waiting.reload();
    found.reload();
    v.inventoryChanged(message);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSearch(typed.trim());
  };
  const list = (sales: SaleRecord[], onlyWaiting: boolean) =>
    sales.map((sale) => (
      <SaleCard
        key={sale.id}
        sale={sale}
        items={onlyWaiting ? sale.items.filter((item) => item.waiting) : sale.items}
        pileItems={onlyWaiting ? [] : sale.pile_items}
        canPost={canPost}
        onSaved={saved}
      />
    ));

  return (
    <>
      <div className="sales-tab-head">
        <h1 className="h2">Returns and lost cards</h1>
        <button className="btn2" hidden={!can("bulk_change")} onClick={() => setWritingOff(true)}>
          Write off a lost or damaged card
        </button>
      </div>
      {writingOff ? <WriteOffForm canPost={canPost} onSaved={saved} onClose={() => setWritingOff(false)} /> : null}

      <LostCards me={v.me} onSaved={saved} />

      <section className="card" aria-label="Waiting to come back" hidden={!canFind}>
        <div className="lbl">Refunded, waiting for the card</div>
        <Problem text={waiting.error} />
        {waiting.data ? list(waiting.data, true) : null}
        {waiting.data?.length === 0 ? <div className="low-value-intro">No cards are on their way back.</div> : null}
      </section>

      <section className="card" aria-label="Find a sale" hidden={!canFind}>
        <form className="returns-search" onSubmit={submit}>
          <label>
            <span className="lbl">Find the sale</span>
            <input
              className="in"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Card, buyer, event, 2026-12-31 or $10"
            />
          </label>
          <button className="btn" type="submit">
            Search
          </button>
        </form>
        {uses("ebay") ? (
          <div className="low-value-intro">
            eBay refunds are booked by the payout file, so for an eBay sale you only say what became of the card.
          </div>
        ) : null}
        <Problem text={found.error} />
        {found.data ? list(found.data, false) : null}
        {found.data?.length === 0 ? (
          <div className="low-value-intro">
            {search ? "No sale found." : "No sales in CARDLOT yet."} Cards sold at a Whatnot show, or before CARDLOT,
            are not in this list.
          </div>
        ) : null}
      </section>
    </>
  );
}

function Problem({ text }: { text: string }) {
  return text ? (
    <div role="alert" className="purchase-error">
      {text}
    </div>
  ) : null;
}
