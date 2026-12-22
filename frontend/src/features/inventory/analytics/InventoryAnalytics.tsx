// Inventory analytics (7d): where the money in stock sits, how old it is, and what sells. Worked out from the cards and
// sales on record, for the cards that match the filters. What the sheet does not hold is named at the bottom.

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { useLoad } from "../../bookkeeping/useLoad";
import { EmptyDatabase, MissingNote, type OpenBooks } from "../../performance/MissingNote";
import { BEGINNING, addDays, todayLocal } from "../../performance/dateRange";
import { noSoldDetails } from "../../performance/missingData";
import { Figure, Problem } from "../../performance/page";
import "../../performance/performance.css";
import { loadDataCheck, loadSales, type Sale } from "../../performance/performanceApi";
import { money, show } from "../../performance/salesLogic";
import { CardDetails } from "../cards/CardDetails";
import { CardFilterPanel } from "../cards/CardFilterPanel";
import { NO_FILTERS, countFilters } from "../cards/cardTableLogic";
import { loadCards, loadFilterChoices, type CardFilters, type CardRow } from "../cards/cardsApi";
import "../inventory.css";
import {
  NOT_IN_THE_SHEET,
  NO_SPORTS,
  PACE_DAYS,
  askingPrices,
  averageAge,
  biggestUnlisted,
  costOf,
  countCards,
  daysOfStock,
  filledIn,
  inStock,
  moneyBy,
  moneyByAge,
  olderThan90,
  percent,
  priceBands,
  type Bar,
} from "./analyticsLogic";

const cardsText = (count: number) => `${count} card${count === 1 ? "" : "s"}`;
const percentText = (value: number | null) => (value === null ? "—" : `${value}%`);

export function InventoryAnalytics({ v }: ViewProps) {
  const [filters, setFilters] = useState<CardFilters>(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const cards = useLoad(
    () => loadCards({ statuses: [], search: "", filters, sort: { key: "serial", ascending: true }, limit: Infinity }),
    JSON.stringify(filters),
  );
  const sales = useLoad(() => loadSales(BEGINNING, todayLocal()));
  const check = useLoad(loadDataCheck);
  const choices = useLoad(loadFilterChoices);
  const [openId, setOpenId] = useState<number | null>(null);
  const filterCount = countFilters(filters);
  const ready = cards.data && sales.data && check.data;
  return (
    <>
      <div className="perf-card-head">
        <h1 className="h2">Inventory analytics</h1>
        <div className="perf-splits">
          {filterCount ? (
            <button className="btn2" onClick={() => setFilters(NO_FILTERS)}>
              Clear all
            </button>
          ) : null}
          <button className="btn2" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
            Filters{filterCount ? ` (${filterCount})` : ""} {showFilters ? "▴" : "▾"}
          </button>
        </div>
      </div>
      {showFilters ? (
        <div className="card">
          <CardFilterPanel filters={filters} choices={choices.data} change={setFilters} />
        </div>
      ) : null}
      <Problem error={cards.error || sales.error || check.error} />
      {!ready && !(cards.error || sales.error || check.error) ? <div className="lbl">Loading…</div> : null}
      {ready && check.data?.cards === 0 ? <EmptyDatabase openBooks={v.openBooks} /> : null}
      {ready && check.data?.cards ? (
        <Analytics
          cards={cards.data?.items ?? []}
          sales={sales.data ?? []}
          withoutSale={check.data.sold_without_sale}
          openBooks={v.openBooks}
          openLots={v.goLots}
          openCard={setOpenId}
        />
      ) : null}
      {openId !== null ? (
        <CardDetails cardId={openId} onClose={() => setOpenId(null)} onSaved={cards.reload} spotOf={() => null} />
      ) : null}
    </>
  );
}

interface AnalyticsProps {
  /** Every card that matches the filters, whatever its status. */
  cards: CardRow[];
  /** Every sale ever; only those of `cards` count here. */
  sales: Sale[];
  /** Sold cards with no sold date or price. */
  withoutSale: number;
  openBooks: OpenBooks;
  openLots: () => void;
  openCard: (cardId: number) => void;
}

function Analytics({ cards, sales, withoutSale, openBooks, openLots, openCard }: AnalyticsProps) {
  const stock = inStock(cards);
  const ids = new Set(cards.map((card) => card.id));
  const sold = sales.filter((sale) => ids.has(sale.card_id));
  const paceStart = addDays(todayLocal(), -PACE_DAYS);
  const recent = sold.filter((sale) => sale.sold_date > paceStart);
  const asking = askingPrices(stock);
  const age = averageAge(stock);
  const lasts = daysOfStock(stock, recent);
  // Cards given back to their owner are gone too, but they were never ours to lose.
  const lost = cards.filter((card) => card.status === "lost" && card.consignment?.direction !== "in");
  const old = olderThan90(stock);
  const hasSports = stock.some((card) => card.sport);
  return (
    <>
      <div className="perf-figure-row">
        <Figure label="Cost in stock" value={money(costOf(stock))} hint={cardsText(countCards(stock))} />
        <Figure
          label="Listed"
          value={percentText(percent(asking.listed, countCards(stock)))}
          hint={`${asking.listed} of ${cardsText(countCards(stock))}`}
        />
        <Figure
          label="Asking over cost"
          value={asking.askingCents ? money(asking.askingCents - asking.costCents) : "—"}
          hint={
            asking.askingCents
              ? `asking ${money(asking.askingCents)}, before fees` +
                (asking.unpriced ? `; ${asking.unpriced} have no price` : "")
              : "no listed card has a price"
          }
        />
        <Figure label="Average age" value={age === null ? "—" : `${age} days`} hint="since purchase, unsold cards" />
        <Figure
          label="Stock would last"
          value={lasts === null ? "—" : `${lasts.toLocaleString("en-US")} days`}
          hint={`${recent.length} sold in the last ${PACE_DAYS} days`}
        />
        <Figure label="Lost" value={money(costOf(lost))} hint={`${cardsText(countCards(lost))}, at cost`} />
      </div>

      <div className="perf-columns">
        <section className="card">
          <div className="perf-card-head">
            <div className="lbl">Where the money is, by lot</div>
            <button className="btn2" onClick={openLots}>
              Did they pay off?
            </button>
          </div>
          <Bars bars={moneyBy(stock, "lot")} />
        </section>
        <section className="card">
          <div className="lbl">How long it has been sitting</div>
          <p className="perf-note">
            {old.cards
              ? `${money(old.costCents)} is tied up in ${cardsText(old.cards)} older than 90 days.`
              : "Nothing in stock is older than 90 days."}
          </p>
          <Bars bars={moneyByAge(stock)} />
        </section>
      </div>

      <section className="card">
        <div className="lbl">What we pay, and what it does</div>
        <div className="perf-table">
          <table>
            <thead>
              <tr>
                <th>Price paid per card</th>
                <th>In stock</th>
                <th>Cost in stock</th>
                <th>Sold</th>
                <th>Share sold</th>
                <th>Days to sell</th>
                <th>Profit per card</th>
              </tr>
            </thead>
            <tbody>
              {priceBands(stock, sold).map((band) => (
                <tr key={band.label}>
                  <td>{band.label}</td>
                  <td>{band.cards}</td>
                  <td>{money(band.costCents)}</td>
                  <td>{band.sold}</td>
                  <td>{percentText(band.soldPercent)}</td>
                  <td>{show("days", band.daysToSell)}</td>
                  <td className={(band.profitPerCardCents ?? 0) < 0 ? "perf-loss" : ""}>
                    {band.profitPerCardCents === null ? "—" : money(band.profitPerCardCents, true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="perf-note">Profit is after fees and shipping, over every sale on record.</div>
        {withoutSale ? <MissingNote missing={noSoldDetails(withoutSale)} openBooks={openBooks} /> : null}
      </section>

      <div className="perf-columns">
        <section className="card">
          <div className="lbl">Most money on Hold, not for sale yet</div>
          <Unlisted cards={biggestUnlisted(stock)} open={openCard} />
        </section>
        <section className="card">
          <div className="lbl">What is filled in, for the cards in stock</div>
          {filledIn(stock).map(({ label, filled, of, use }) => (
            <div key={label} className="stock-bar">
              <span>
                {label}
                <span className="perf-note">for {use}</span>
              </span>
              <Track share={of ? filled / of : 0} done={filled === of} />
              <b>
                {filled} of {of}
              </b>
            </div>
          ))}
        </section>
      </div>

      {hasSports ? (
        <section className="card">
          <div className="lbl">Cost in stock by sport</div>
          <Bars bars={moneyBy(stock, "sport")} />
        </section>
      ) : null}
      <section className="card">
        <div className="lbl">What needs more information</div>
        {(hasSports ? NOT_IN_THE_SHEET : [NO_SPORTS, ...NOT_IN_THE_SHEET]).map((missing) => (
          <MissingNote key={missing.short} missing={missing} openBooks={openBooks} />
        ))}
      </section>
    </>
  );
}

function Bars({ bars }: { bars: Bar[] }) {
  const most = Math.max(1, ...bars.map((row) => row.costCents));
  if (bars.length === 0) return <div className="perf-note">No cards in stock match.</div>;
  return bars.map((row) => (
    <div key={row.label} className="stock-bar">
      <span>
        {row.label}
        <span className="perf-note">{cardsText(row.cards)}</span>
      </span>
      <Track share={row.costCents / most} />
      <b>{money(row.costCents)}</b>
    </div>
  ));
}

function Track({ share, done = false }: { share: number; done?: boolean }) {
  return (
    <span className="perf-track">
      <span className={done ? "done" : ""} style={{ width: `${Math.round(100 * share)}%` }} />
    </span>
  );
}

function Unlisted({ cards, open }: { cards: CardRow[]; open: (cardId: number) => void }) {
  if (cards.length === 0) return <div className="perf-note">Nothing is on Hold.</div>;
  return cards.map((card) => (
    <button key={card.id} className="sp stock-held" onClick={() => open(card.id)}>
      <span>
        {card.serial} · {card.description}
      </span>
      <b>{money(card.cost_cents, true)}</b>
    </button>
  ));
}
