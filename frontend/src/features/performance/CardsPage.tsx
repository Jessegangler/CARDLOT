// Performance › What sells best: sales split by what is on the card (player, team, year, rookie, brand, parallel,
// numbering, autograph, patch, grade) and by price, channel and lot. Click a group to see its cards. The traits are
// read from the card titles (cardTraits.ts) until cards get boxes for them.

import { useState } from "react";
import { BreakdownTable } from "./BreakdownTable";
import { cardLink } from "../inventory/cards/cardLink";
import { MissingNote } from "./MissingNote";
import { byTrait, isUnknown, salesIn, SORTS, TRAITS, type SortBy, type Trait } from "./cardTraits";
import { dayLabel } from "./dateRange";
import { incomplete, missingSales } from "./missingData";
import type { PageProps } from "./page";
import { money, salesBetween, show } from "./salesLogic";

const FIRST_ROWS = 15;
const MOST_CARDS = 25;

export function CardsPage({ sales, check, range, openBooks }: PageProps) {
  const [trait, setTrait] = useState<Trait>("player");
  const [sortBy, setSortBy] = useState<SortBy>("profit");
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const current = salesBetween(sales, range);
  const missing = missingSales(current, check);
  if (missing) return <MissingNote missing={missing} openBooks={openBooks} />;
  if (current.length === 0) return <div className="card">No sales in these dates.</div>;

  const rows = byTrait(current, trait, sortBy);
  const found = rows.filter((row) => !isUnknown(row.label));
  const label = TRAITS.find((choice) => choice.key === trait)?.label ?? "";
  const shown = all ? rows : rows.slice(0, FIRST_ROWS);
  const pickTrait = (next: Trait) => {
    setTrait(next);
    setOpen(null);
    setAll(false);
  };

  return (
    <>
      {incomplete(current, check).map((note) => (
        <MissingNote key={note.short} missing={note} openBooks={openBooks} />
      ))}
      <section className="card">
        <div className="perf-card-head">
          <div className="lbl">Break down by</div>
        </div>
        <div className="perf-splits perf-traits">
          {TRAITS.map(({ key, label: name }) => (
            <button
              key={key}
              className={key === trait ? "chip perf-split on" : "chip perf-split"}
              aria-pressed={key === trait}
              onClick={() => pickTrait(key)}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="perf-splits perf-traits">
          <span className="lbl">Sort</span>
          {SORTS.map(({ key, label: name }) => (
            <button
              key={key}
              className={key === sortBy ? "chip perf-split on" : "chip perf-split"}
              aria-pressed={key === sortBy}
              onClick={() => setSortBy(key)}
            >
              {name}
            </button>
          ))}
        </div>
        {found[0] ? (
          <p className="perf-note">
            Top {label.toLowerCase()}: <b>{found[0].label}</b>, {found[0].cards} sold for {money(found[0].profitCents)}{" "}
            profit, {show("margin", found[0].margin)} margin, {show("days", found[0].days)} to sell.
          </p>
        ) : null}
        <BreakdownTable
          first={label}
          rows={shown}
          open={open}
          pick={(group) => setOpen(open === group ? null : group)}
          detail={(group) => <GroupCards sales={salesIn(current, trait, group)} />}
        />
        {rows.length > FIRST_ROWS ? (
          <button className="btn2 perf-more" onClick={() => setAll(!all)}>
            {all ? "Show the top 15" : `Show all ${rows.length}`}
          </button>
        ) : null}
        <p className="perf-note">
          Read from the card titles. A card whose title doesn't name its {label.toLowerCase()} is counted at the bottom.
        </p>
      </section>
    </>
  );
}

function GroupCards({ sales }: { sales: ReturnType<typeof salesIn> }) {
  return (
    <ul className="perf-group-cards">
      {sales.slice(0, MOST_CARDS).map((sale) => (
        <li
          key={`${sale.card_id} ${sale.sold_date}`}
          {...cardLink({ id: sale.card_id, title: sale.description, sport: sale.sport })}
        >
          <span>{sale.description}</span>
          <span className="lbl">{dayLabel(sale.sold_date)}</span>
          <span>{money(sale.price_cents, true)}</span>
          <b className={sale.profit_cents < 0 ? "perf-loss" : ""}>{money(sale.profit_cents, true)}</b>
        </li>
      ))}
      {sales.length > MOST_CARDS ? <li className="lbl">and {sales.length - MOST_CARDS} more</li> : null}
    </ul>
  );
}
