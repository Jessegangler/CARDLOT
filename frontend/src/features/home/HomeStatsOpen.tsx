// What Home's two boxes show when opened (#137): every sale behind Total sales, chart first, and every card behind
// Current listings. Only real data: the sales Home already loads, and the listed cards from the inventory.

import { useState } from "react";
import { NotConnected } from "../../lib/NotConnected";
import { useLoad } from "../bookkeeping/useLoad";
import { CardDetails } from "../inventory/cards/CardDetails";
import { loadCards, type CardRow } from "../inventory/cards/cardsApi";
import { NO_FILTERS } from "../inventory/cards/cardTableLogic";
import { BEGINNING, buckets, dayLabel, daysIn, type DateRange } from "../performance/dateRange";
import type { Sale } from "../performance/performanceApi";
import { SalesChart } from "../performance/SalesChart";
import { money, salesBetween, total } from "../performance/salesLogic";

/** A card listed this long may need a new price. */
export const LONG_LISTED_DAYS = 30;
/** More than the inventory will hold for years; loadCards fetches them 500 at a time. */
const ALL_LISTED = 100_000;

/** The chart's bars for the chosen dates. "All time" starts at the first sale, not at the beginning of the calendar. */
export function salesBars(range: DateRange, sales: Sale[]) {
  const firstSale = sales.reduce((first, sale) => (sale.sold_date < first ? sale.sold_date : first), range.to);
  return buckets({ from: range.from === BEGINNING ? firstSale : range.from, to: range.to });
}

/** Sales, profit and cards for the chosen bar's sales, or for all of them. */
export function salesSummary(sales: Sale[]) {
  return { sold: total(sales, "sales"), profit: total(sales, "profit"), cards: sales.length };
}

interface SalesOpenProps {
  range: DateRange;
  sales: Sale[];
  startBar: string | null;
  openPerformance: () => void;
}

export function SalesOpen({ range, sales, startBar, openPerformance }: SalesOpenProps) {
  const { unit, bars } = salesBars(range, sales);
  const [chosen, setChosen] = useState<string | null>(startBar);
  const bar = bars.find((b) => b.from === chosen);
  const shown = bar ? salesBetween(sales, bar) : sales;
  const { sold, profit, cards } = salesSummary(shown);
  return (
    <div className="home-open">
      <div className="home-open-sums" aria-label="Totals">
        <span>
          <b>{money(sold, true)}</b> sold
        </span>
        <span>
          <b>{money(profit, true)}</b> profit
        </span>
        <span>
          <b>{cards}</b> {cards === 1 ? "card" : "cards"}
        </span>
        <span className="home-open-for">
          {!bar ? range.label : bar.from === bar.to || unit === "month" ? bar.label : `${bar.label} – ${dayLabel(bar.to)}`}
        </span>
      </div>
      {sales.length === 0 ? <p className="home-stat-note">No sales in these dates.</p> : null}
      <SalesChart
        title="Sales"
        metric="sales"
        sales={sales}
        unit={unit}
        bars={bars}
        missing={null}
        openBooks={() => undefined}
        initialOpen={startBar}
        onOpen={setChosen}
        saleFigures={SaleFigures}
      />
      <button className="btn home-open-more" onClick={openPerformance}>
        More in Performance →
      </button>
    </div>
  );
}

function SaleFigures(sale: Sale) {
  const feesAndShipping = sale.price_cents - sale.net_cents;
  return (
    <span className="home-sale-figures">
      <span>
        <b>{money(sale.price_cents, true)}</b>
        <i>price</i>
      </span>
      <span>
        {sale.fees_known ? money(feesAndShipping, true) : "fees not known yet"}
        <i>fees and shipping</i>
      </span>
      <span>
        {money(sale.cost_cents, true)}
        <i>cost</i>
      </span>
      <span className={sale.profit_cents < 0 ? "loss" : ""}>
        <b>{money(sale.profit_cents, true)}</b>
        <i>profit</i>
      </span>
      <span>
        {sale.days_to_sell === null ? "—" : sale.days_to_sell}
        <i>days to sell</i>
      </span>
    </span>
  );
}

type ListingSort = "days" | "price" | "cost";
const SORTS: { key: ListingSort; label: string }[] = [
  { key: "days", label: "Days listed" },
  { key: "price", label: "Asking price" },
  { key: "cost", label: "Cost" },
];

/** Days from the listed date to today; null when the date isn't set. */
export function daysListed(card: CardRow, today: string): number | null {
  return card.listed_date ? daysIn({ from: card.listed_date, to: today }) - 1 : null;
}

/** Longest listed first by default; cards with nothing set go last whichever way. */
export function sortListings(cards: CardRow[], sort: ListingSort, today: string): CardRow[] {
  const value = (card: CardRow) =>
    sort === "days" ? daysListed(card, today) : sort === "price" ? card.listed_price_cents : card.cost_cents;
  return [...cards].sort((a, b) => (value(b) ?? -Infinity) - (value(a) ?? -Infinity) || a.id - b.id);
}

export function listingsSummary(cards: CardRow[], today: string) {
  return {
    count: cards.length,
    asking: cards.reduce((sum, card) => sum + (card.listed_price_cents ?? 0), 0),
    cost: cards.reduce((sum, card) => sum + card.cost_cents, 0),
    long: cards.filter((card) => (daysListed(card, today) ?? 0) >= LONG_LISTED_DAYS).length,
  };
}

export function ListingsOpen({ today }: { today: string }) {
  const loaded = useLoad(() =>
    loadCards({
      statuses: ["listed"],
      search: "",
      filters: NO_FILTERS,
      sort: { key: "serial", ascending: true },
      limit: ALL_LISTED,
    }),
  );
  const [sort, setSort] = useState<ListingSort>("days");
  const [openId, setOpenId] = useState<number | null>(null);

  if (!loaded.data) return <p className="home-stat-note">{loaded.error || "Loading the listed cards…"}</p>;
  const cards = sortListings(loaded.data.items, sort, today);
  const { count, asking, cost, long } = listingsSummary(cards, today);
  return (
    <div className="home-open">
      <div className="home-open-sums" aria-label="Totals">
        <span>
          <b>{count.toLocaleString("en-US")}</b> listed
        </span>
        <span>
          <b>{money(asking, true)}</b> asking
        </span>
        <span>
          <b>{money(cost, true)}</b> cost
        </span>
        <span>
          <b>{long}</b> listed {LONG_LISTED_DAYS}+ days
        </span>
      </div>
      {count === 0 ? <p className="home-stat-note">No cards are listed right now.</p> : null}
      {count ? (
        <>
          <div className="home-open-sort" role="group" aria-label="Sort by">
            {SORTS.map((option) => (
              <button
                key={option.key}
                className={option.key === sort ? "chip on" : "chip"}
                aria-pressed={option.key === sort}
                onClick={() => setSort(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>
          <div className="home-listings">
            {cards.map((card) => (
              <ListingRow key={card.id} card={card} today={today} open={() => setOpenId(card.id)} />
            ))}
          </div>
        </>
      ) : null}
      <NotConnected
        what={
          "Views, watchers and offers for each listing will show here. " +
          "A listed card doesn't yet record which site it is on."
        }
        connection="the eBay API, using Jesse's eBay sign-in"
      />
      {openId !== null ? (
        <CardDetails cardId={openId} onClose={() => setOpenId(null)} onSaved={loaded.reload} spotOf={() => null} />
      ) : null}
    </div>
  );
}

function ListingRow({ card, today, open }: { card: CardRow; today: string; open: () => void }) {
  const days = daysListed(card, today);
  const price = card.listed_price_cents;
  return (
    <button className="home-listing" onClick={open} onDoubleClick={(event) => event.stopPropagation()}>
      <span className="home-listing-card">
        <b>{card.description || card.serial}</b>
        <span>
          {card.serial} · listed {card.listed_date ?? "not set"}
        </span>
      </span>
      <span className="home-sale-figures">
        <span>
          <b>{price === null ? "not set" : money(price, true)}</b>
          <i>asking</i>
        </span>
        <span>
          {money(card.cost_cents, true)}
          <i>cost</i>
        </span>
        <span className={price !== null && price < card.cost_cents ? "loss" : ""}>
          {price === null ? "—" : money(price - card.cost_cents, true)}
          <i>difference before fees</i>
        </span>
        <span className={days !== null && days >= LONG_LISTED_DAYS ? "long" : ""}>
          {days === null ? "not set" : days}
          <i>days listed</i>
        </span>
      </span>
    </button>
  );
}
