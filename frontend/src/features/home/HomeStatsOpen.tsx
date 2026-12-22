// What Home's two boxes show when opened (#137): every sale behind Total sales, chart first, and every card behind
// Current listings. Only real data: the sales Home already loads, and the listed cards from the inventory.

import { useState } from "react";
import { NotConnected } from "../../lib/NotConnected";
import { useLoad } from "../bookkeeping/useLoad";
import { CardDetails } from "../inventory/cards/CardDetails";
import { loadCards, type CardRow } from "../inventory/cards/cardsApi";
import { NO_FILTERS } from "../inventory/cards/cardTableLogic";
import { dayLabel, type DateRange } from "../performance/dateRange";
import type { Missing } from "../performance/missingData";
import type { OpenBooks } from "../performance/MissingNote";
import type { Sale } from "../performance/performanceApi";
import { SalesChart } from "../performance/SalesChart";
import { money, salesBetween } from "../performance/salesLogic";
import {
  LONG_LISTED_DAYS,
  daysListed,
  listingsSummary,
  noSalesWords,
  salesBars,
  salesSummary,
  sortListings,
  type ListingSort,
} from "./homeStatsLogic";

/** More than the inventory will hold for years; loadCards fetches them 500 at a time. */
const ALL_LISTED = 100_000;

interface SalesOpenProps {
  range: DateRange;
  sales: Sale[];
  /** Why there are no sales, when it isn't just the dates (#267). */
  missing: Missing | null;
  startBar: string | null;
  openPerformance: () => void;
  openBooks: OpenBooks;
}

export function SalesOpen({ range, sales, missing, startBar, openPerformance, openBooks }: SalesOpenProps) {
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
          {!bar
            ? range.label
            : bar.from === bar.to || unit === "month"
              ? bar.label
              : `${bar.label} – ${dayLabel(bar.to)}`}
        </span>
      </div>
      {sales.length === 0 && !missing ? <p className="home-stat-note">{noSalesWords(range)}</p> : null}
      <SalesChart
        title="Sales"
        metric="sales"
        sales={sales}
        unit={unit}
        bars={bars}
        missing={missing}
        openBooks={openBooks}
        initialOpen={startBar}
        onOpen={setChosen}
        saleFigures={SaleFigures}
      />
      {!bar && sales.length ? <AllSales sales={sales} /> : null}
      <button className="btn home-open-more" onClick={openPerformance}>
        More in Performance →
      </button>
    </div>
  );
}

/** With no bar chosen, every sale in the dates, newest first. Choosing a bar narrows it to that bar's sales. */
function AllSales({ sales }: { sales: Sale[] }) {
  const newestFirst = [...sales].sort((a, b) => b.sold_date.localeCompare(a.sold_date) || a.card_id - b.card_id);
  return (
    <div className="home-all-sales" aria-label="Every sale in these dates">
      <div className="lbl">Every sale in these dates · choose a bar to narrow it</div>
      {newestFirst.map((sale) => (
        <div key={sale.card_id} className="perf-sale">
          <span />
          <span className="perf-sale-card">
            <b>{sale.description}</b>
            <span>
              {dayLabel(sale.sold_date)} · {sale.channel}
            </span>
          </span>
          <SaleFigures {...sale} />
        </div>
      ))}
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

const SORTS: { key: ListingSort; label: string }[] = [
  { key: "days", label: "Days listed" },
  { key: "price", label: "Asking price" },
  { key: "cost", label: "Cost" },
];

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
        kind="connect"
        needs={["ebay"]}
        what={
          "Views, watchers and offers for each listing will show here. " +
          "A listed card doesn't yet record which site it is on."
        }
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
