// Performance › Sales and profit: period by period, which prices earn, and the best and worst sales. What the business
// kept after every cost is on What we kept.

import { BreakdownTable } from "./BreakdownTable";
import { MissingNote } from "./MissingNote";
import { byPeriod, byPrice } from "./breakdownLogic";
import { BEGINNING, buckets, dayLabel } from "./dateRange";
import { incomplete, missingSales } from "./missingData";
import type { PageProps } from "./page";
import type { Sale } from "./performanceApi";
import { groupOf, money, salesBetween } from "./salesLogic";

const SHOWN_SALES = 5;

export function ProfitPage({ sales, check, range, openBooks, openPage }: PageProps) {
  const current = salesBetween(sales, range);
  const missing = missingSales(current, check);
  if (missing) return <MissingNote missing={missing} openBooks={openBooks} />;
  if (current.length === 0) return <div className="card">No sales in these dates.</div>;

  const firstDay = range.from === BEGINNING ? current[0].sold_date : range.from;
  const { unit, bars } = buckets({ from: firstDay, to: range.to });
  const byProfit = [...current].sort((a, b) => b.profit_cents - a.profit_cents);
  const losses = byProfit.filter((sale) => sale.profit_cents < 0).reverse();
  return (
    <>
      {incomplete(current, check).map((note) => (
        <MissingNote key={note.short} missing={note} openBooks={openBooks} />
      ))}
      <section className="card perf-note">
        These figures are per sale, without the costs of running the business.{" "}
        <button className="acctLink" onClick={() => openPage("kept")}>
          See what we kept after every cost
        </button>
      </section>
      <section className="card">
        <div className="lbl">By {unit}</div>
        <BreakdownTable first={unit[0].toUpperCase() + unit.slice(1)} rows={byPeriod(current, bars)} />
      </section>
      <section className="card">
        <div className="lbl">Which prices earn</div>
        <BreakdownTable first="Sold price" rows={byPrice(current)} />
      </section>
      <div className="perf-columns">
        <SalesList title="Best sales" sales={byProfit.slice(0, SHOWN_SALES)} />
        <SalesList
          title={losses.length ? `Sold at a loss (${losses.length} in all)` : "Sold at a loss"}
          sales={losses.slice(0, SHOWN_SALES)}
        />
      </div>
    </>
  );
}

function SalesList({ title, sales }: { title: string; sales: Sale[] }) {
  return (
    <section className="card">
      <div className="lbl">{title}</div>
      {sales.length === 0 ? <div className="perf-empty">None in these dates.</div> : null}
      {sales.map((sale, index) => (
        <div key={`${sale.card_id}-${index}`} className="perf-listed">
          <span className="perf-sale-card">
            <b>{sale.description}</b>
            <span>
              {dayLabel(sale.sold_date)} · {groupOf(sale, "lot")} · cost {money(sale.cost_cents, true)}, sold{" "}
              {money(sale.price_cents, true)}
            </span>
          </span>
          <b className={sale.profit_cents < 0 ? "perf-loss" : ""}>{money(sale.profit_cents, true)}</b>
        </div>
      ))}
    </section>
  );
}
