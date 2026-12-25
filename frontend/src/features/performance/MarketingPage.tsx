// Performance › Marketing: how the listings are doing and what the giveaways cost, from what the app knows, and what eBay, Whatnot and YouTube
// figures would require.

import { uses } from "../../lib/features";
import { useLoad } from "../bookkeeping/useLoad";
import { loadInventorySummary, type InventorySummary } from "../inventory/dashboard/summaryApi";
import { loadLowValueCards } from "../inventory/lowValue/lowValueApi";
import { giveawayTotals, type GiveawayTotals } from "../inventory/lowValue/lowValueLogic";
import { EmptyDatabase } from "./MissingNote";
import { OutsideAnalytics } from "./OutsideAnalytics";
import { Figure, Problem, type PageProps } from "./page";
import { money } from "./salesLogic";

export function MarketingPage({ check, openBooks, openInventory }: PageProps) {
  const summary = useLoad(loadInventorySummary);
  const lowValue = useLoad(loadLowValueCards);
  const giveaways = giveawayTotals(lowValue.data?.moves ?? []);
  return (
    <>
      <Problem error={summary.error || lowValue.error} />
      {check.cards === 0 ? <EmptyDatabase openBooks={openBooks} /> : null}
      {check.cards > 0 && summary.data ? <Listings summary={summary.data} open={() => openInventory("db")} /> : null}
      {giveaways.cards > 0 ? <Giveaways totals={giveaways} open={() => openInventory("low")} /> : null}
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

function Giveaways({ totals, open }: { totals: GiveawayTotals; open: () => void }) {
  return (
    <section className="card">
      <div className="perf-card-head">
        <div className="lbl">Giveaways so far</div>
        <button className="btn2" hidden={!uses("low_value")} onClick={open}>
          Open low-value cards
        </button>
      </div>
      <div className="perf-figure-row">
        <Figure label="Cards given away" value={totals.cards.toLocaleString("en-US")} hint="low-value cards" />
        <Figure label="What they cost" value={money(totals.costCents, true)} hint="booked as advertising" />
        {uses("whatnot") || totals.streams ? (
          <Figure label="Streams" value={String(totals.streams)} hint="Whatnot shows with giveaways" />
        ) : null}
      </div>
    </section>
  );
}
