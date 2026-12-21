// Performance › Marketing: how the listings are doing from what the app knows, and what eBay, Whatnot and YouTube
// figures would require.

import { useLoad } from "../bookkeeping/useLoad";
import { loadInventorySummary, type InventorySummary } from "../inventory/dashboard/summaryApi";
import { MissingNote } from "./MissingNote";
import { OutsideAnalytics } from "./OutsideAnalytics";
import { NO_INVENTORY } from "./missingData";
import { Figure, Problem, type PageProps } from "./page";
import { money } from "./salesLogic";

export function MarketingPage({ check, openBooks, openInventory }: PageProps) {
  const summary = useLoad(loadInventorySummary);
  return (
    <>
      <Problem error={summary.error} />
      {check.cards === 0 ? <MissingNote missing={NO_INVENTORY} openBooks={openBooks} /> : null}
      {check.cards > 0 && summary.data ? <Listings summary={summary.data} open={() => openInventory("db")} /> : null}
      <OutsideAnalytics openBooks={openBooks} />
    </>
  );
}

function Listings({ summary, open }: { summary: InventorySummary; open: () => void }) {
  const { cards_listed: listed, cards_in_stock: inStock, listed_without_price: noPrice } = summary;
  const slow = summary.attention.listed_too_long;
  const share = (part: number, whole: number) => (whole ? `${Math.round((100 * part) / whole)}%` : "—");
  return (
    <section className="card">
      <div className="perf-card-head">
        <div className="lbl">Your listings today</div>
        <button className="btn2" onClick={open}>
          Open inventory
        </button>
      </div>
      <div className="perf-figure-row">
        <Figure label="Listed" value={String(listed)} hint={`${share(listed, inStock)} of the cards in stock`} />
        <Figure label="Not listed yet" value={String(inStock - listed)} hint="in stock and not for sale online" />
        <Figure label="Listed 30+ days" value={String(slow)} hint={`${share(slow, listed)} of the listings`} />
        <Figure
          label="Asking prices"
          value={money(summary.listed_value_cents)}
          hint={noPrice ? `${noPrice} listed cards have no price here` : "every listed card has a price"}
        />
        <Figure
          label="Sell-through"
          value={summary.sell_through_percent === null ? "—" : `${summary.sell_through_percent}%`}
          hint="sold in the last 90 days, of those and the stock"
        />
      </div>
    </section>
  );
}
