// Performance › Sales and profit: the way from sales to profit, over time, by price and by how each card turned out,
// down to the cards themselves. Clicking a bar narrows everything on the page to it. What the business kept after every
// cost is on What we kept.

import { useRef, useState } from "react";
import { BreakdownTable } from "./BreakdownTable";
import { ExplainSales } from "./ExplainSales";
import { MissingNote } from "./MissingNote";
import { byPeriod, byPrice, inPriceBand } from "./breakdownLogic";
import { BEGINNING, buckets, type Bucket } from "./dateRange";
import { incomplete, missingSales } from "./missingData";
import type { PageProps } from "./page";
import type { Sale } from "./performanceApi";
import { MoneyPath } from "./profit/MoneyPath";
import { PriceGraph } from "./profit/PriceGraph";
import { ProfitOverTime } from "./profit/ProfitOverTime";
import { ResultGraph } from "./profit/ResultGraph";
import { SaleRows, SalesList } from "./profit/SalesList";
import "./profit/profit.css";
import { inOrder, pickedSales, type Part, type PickedIn, type Picks } from "./profit/profitLogic";
import { money, salesBetween, total } from "./salesLogic";

export function ProfitPage({ sales, check, range, before, openBooks, openPage }: PageProps) {
  const [part, setPart] = useState<Part>("profit");
  const [clicked, setClicked] = useState<Picks>({});
  const [why, setWhy] = useState<string | null>(null);
  const lists = useRef<HTMLDivElement>(null);

  const current = salesBetween(sales, range);
  const missing = missingSales(current, check);
  if (missing) return <MissingNote missing={missing} openBooks={openBooks} />;
  if (current.length === 0) return <div className="card">No sales in these dates.</div>;

  // "All time" starts at the first sale, not at the beginning of the calendar.
  const firstDay = range.from === BEGINNING ? current[0].sold_date : range.from;
  const { unit, bars } = buckets({ from: firstDay, to: range.to });
  const pickedBar = bars.find((bar) => bar.from === clicked.period);
  // Other dates have other bars, so a period that is no longer in the graph is not picked either.
  const picks: Picks = { ...clicked, period: pickedBar?.from };
  const pick = (where: PickedIn) => (what: string) =>
    setClicked({ ...picks, [where]: picks[where] === what ? undefined : what });
  const shown = pickedSales(current, picks, bars);
  const earlier = before && !pickedBar ? pickedSales(salesBetween(sales, before), picks, []) : null;
  // One panel at a time: the sale asked about, or else the picked period or price (#327).
  const one = shown.find((sale) => saleKey(sale) === why);
  const barBefore = pickedBar ? bars[bars.indexOf(pickedBar) - 1] : undefined;
  const group = !one && (picks.period || picks.price) && shown.length > 0;
  const groupBefore = barBefore
    ? {
        sales: pickedSales(salesBetween(current, barBefore), { ...picks, period: undefined }, []),
        label: `the ${unit} before`,
      }
    : earlier
      ? { sales: earlier, label: before?.label ?? "" }
      : null;
  return (
    <>
      {incomplete(current, check).map((note) => (
        <MissingNote key={note.short} missing={note} openBooks={openBooks} />
      ))}
      <Narrowed
        picks={picks}
        periodLabel={pickedBar ? (unit === "week" ? `Week of ${pickedBar.label}` : pickedBar.label) : ""}
        cards={shown.length}
        profitCents={total(shown, "profit")}
        remove={(where) => setClicked({ ...picks, [where]: undefined })}
        clear={() => setClicked({})}
        seeCards={() => lists.current?.scrollIntoView({ behavior: "smooth", block: "center" })}
      />
      {group ? (
        <section className="card fadeIn" aria-label="About what you picked">
          <ExplainSales
            key={`${picks.period} ${picks.price} ${picks.result}`}
            sales={shown}
            before={groupBefore}
            usual={current}
            askFirst="channel"
            onClose={() => setClicked({})}
          />
        </section>
      ) : null}
      <MoneyPath sales={shown} earlier={earlier} beforeLabel={before?.label ?? ""} charted={part} chart={setPart} />
      <ProfitOverTime
        sales={pickedSales(current, picks, bars, "period")}
        unit={unit}
        bars={bars}
        part={part}
        changePart={setPart}
        picked={picks.period}
        pick={pick("period")}
      />
      <div className="perf-columns even">
        <PriceGraph sales={pickedSales(current, picks, bars, "price")} picked={picks.price} pick={pick("price")} />
        <ResultGraph sales={pickedSales(current, picks, bars, "result")} picked={picks.result} pick={pick("result")} />
      </div>
      <div ref={lists} className="perf-columns even">
        <SalesList
          title="Best sales"
          sales={shown.filter((sale) => sale.profit_cents >= 0)}
          none="None in what you picked."
          explain={(sale) => setWhy(saleKey(sale))}
        />
        <SalesList
          title="Sold at a loss"
          sales={shown.filter((sale) => sale.profit_cents < 0)}
          none="None. Nothing here lost money."
          explain={(sale) => setWhy(saleKey(sale))}
        />
      </div>
      {one ? (
        <section className="card fadeIn" aria-label="About this sale">
          <ExplainSales key={why} sales={[one]} usual={current} onClose={() => setWhy(null)} />
        </section>
      ) : null}
      <AllFigures sales={shown} unit={unit} bars={bars} />
      <p className="perf-note">
        These figures are per sale, without the costs of running the business.{" "}
        <button className="acctLink" onClick={() => openPage("kept")}>
          See what we kept after every cost
        </button>
      </p>
    </>
  );
}

const saleKey = (sale: Sale) => `${sale.card_id} ${sale.sold_date}`;

interface NarrowedProps {
  picks: Picks;
  periodLabel: string;
  cards: number;
  profitCents: number;
  remove: (where: PickedIn) => void;
  clear: () => void;
  seeCards: () => void;
}

/** What the page is narrowed to. It stays in view while scrolling, so it is clear why the figures are smaller. */
function Narrowed({ picks, periodLabel, cards, profitCents, remove, clear, seeCards }: NarrowedProps) {
  const chosen = (
    [
      ["period", periodLabel],
      ["price", picks.price],
      ["result", picks.result],
    ] as [PickedIn, string | undefined][]
  ).filter(([, label]) => label);
  if (chosen.length === 0) {
    return (
      <div className="card profit-narrowed empty">
        Click any bar to narrow the whole page to it. Click it again to undo.
      </div>
    );
  }
  return (
    <div className="card profit-narrowed fadeIn" role="status">
      <span className="lbl">Showing only</span>
      {chosen.map(([where, label]) => (
        <button key={where} className="chip perf-split on" aria-label={`Remove ${label}`} onClick={() => remove(where)}>
          {label} ✕
        </button>
      ))}
      <span>
        {cards} {cards === 1 ? "card" : "cards"}, {money(profitCents)} profit
      </span>
      <button className="btn2" onClick={seeCards}>
        See the cards
      </button>
      <button className="btn2" onClick={clear}>
        Show everything
      </button>
    </div>
  );
}

interface AllFiguresProps {
  sales: Sale[];
  unit: string;
  bars: Bucket[];
}

/** Every figure as a table, for who wants the exact numbers. A row opens to its cards. */
function AllFigures({ sales, unit, bars }: AllFiguresProps) {
  const [by, setBy] = useState<"period" | "price">("period");
  const [open, setOpen] = useState<string | null>(null);
  const choices = [
    { key: "period", label: `By ${unit}` },
    { key: "price", label: "By price" },
  ] as const;
  const salesInRow = (label: string) => {
    const bar = bars.find((one) => one.label === label);
    if (by === "price") return sales.filter((sale) => inPriceBand(sale, label));
    return bar ? salesBetween(sales, bar) : [];
  };
  return (
    <section className="card">
      <div className="perf-card-head">
        <div className="lbl">All the numbers</div>
        <div className="perf-splits">
          {choices.map(({ key, label }) => (
            <button
              key={key}
              className={key === by ? "chip perf-split on" : "chip perf-split"}
              aria-pressed={key === by}
              onClick={() => {
                setBy(key);
                setOpen(null);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <BreakdownTable
        first={by === "period" ? unit[0].toUpperCase() + unit.slice(1) : "Sold price"}
        rows={by === "period" ? byPeriod(sales, bars) : byPrice(sales)}
        open={open}
        pick={(label) => setOpen(open === label ? null : label)}
        detail={(label) => (
          <div className="profit-list short">
            <SaleRows sales={inOrder(salesInRow(label), "most")} />
          </div>
        )}
      />
    </section>
  );
}
