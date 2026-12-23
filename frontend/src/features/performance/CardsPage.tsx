// Performance › What sells best: sales split by what is on the card (player, team, year, rookie, brand, parallel,
// numbering, autograph, patch, grade) and by price, channel and lot. Click a group to see its cards. Several can be
// picked at once: the rows are then the combinations. The traits are read from the card titles (cardTraits.ts) until
// cards get boxes for them.

import { useState } from "react";
import { BreakdownTable } from "./BreakdownTable";
import { cardLink } from "../inventory/cards/cardLink";
import { MissingNote } from "./MissingNote";
import { byTraits, isUnknown, salesIn, SORTS, TRAITS, type SortBy, type Trait } from "./cardTraits";
import { dayLabel } from "./dateRange";
import { incomplete, missingSales } from "./missingData";
import type { PageProps } from "./page";
import { money, salesBetween, show } from "./salesLogic";

const FIRST_ROWS = 15;
const MOST_CARDS = 25;

export function CardsPage({ sales, check, range, openBooks }: PageProps) {
  const [traits, setTraits] = useState<Trait[]>(["player"]);
  const [sortBy, setSortBy] = useState<SortBy>("profit");
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const current = salesBetween(sales, range);
  const missing = missingSales(current, check);
  if (missing) return <MissingNote missing={missing} openBooks={openBooks} />;
  if (current.length === 0) return <div className="card">No sales in these dates.</div>;

  const rows = traits.length ? byTraits(current, traits, sortBy) : [];
  const found = rows.filter((row) => !isUnknown(row.label));
  const picked = TRAITS.filter(({ key }) => traits.includes(key));
  const combined = picked.length > 1;
  const label = combined ? "Combination" : (picked[0]?.label ?? "");
  const shown = all ? rows : rows.slice(0, FIRST_ROWS);
  /** Turns one trait on or off. They stay in the order of the buttons, so the rows read the same however picked. */
  const toggleTrait = (changed: Trait) => {
    setTraits(
      TRAITS.map(({ key }) => key).filter((key) => (key === changed ? !traits.includes(key) : traits.includes(key))),
    );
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
          <div className="lbl">Break down by (pick as many as you like)</div>
        </div>
        <div className="perf-splits perf-traits">
          {TRAITS.map(({ key, label: name }) => (
            <button
              key={key}
              className={traits.includes(key) ? "chip perf-split on" : "chip perf-split"}
              aria-pressed={traits.includes(key)}
              onClick={() => toggleTrait(key)}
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
        {picked.length ? (
          <div className={combined ? "perf-combinations" : undefined}>
            <BreakdownTable
              first={label}
              rows={shown}
              open={open}
              pick={(group) => setOpen(open === group ? null : group)}
              detail={(group) => <GroupCards sales={salesIn(current, traits, group)} />}
            />
          </div>
        ) : (
          <p className="perf-empty">Pick at least one above.</p>
        )}
        {rows.length > FIRST_ROWS ? (
          <button className="btn2 perf-more" onClick={() => setAll(!all)}>
            {all ? "Show the top 15" : `Show all ${rows.length}`}
          </button>
        ) : null}
        {combined ? (
          <p className="perf-note">
            Each row is one exact combination of what you picked. What a card doesn't have is left out of its row. Read
            from the card titles; cards missing a player, team, year or brand are at the bottom.
          </p>
        ) : null}
        {picked.length === 1 ? (
          <p className="perf-note">
            Read from the card titles. A card whose title doesn't name its {label.toLowerCase()} is counted at the
            bottom.
          </p>
        ) : null}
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
