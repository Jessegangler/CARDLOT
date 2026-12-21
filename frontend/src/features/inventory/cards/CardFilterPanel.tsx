// The card database's filter panel: a drop-down for sport, lot, assigned to and location, and ranges for cost, listed
// price and purchase date. Every filter set must match.

import { useState, type ReactNode } from "react";
import { CHOICE_FILTERS, centsLimit } from "./cardTableLogic";
import type { CardFilters, FilterChoices } from "./cardsApi";

const ANY = "any";
/** Marks a real choice, so a card with nothing filled in ("") is not mistaken for "Any". */
const CHOICE_MARK = "=";

interface CardFilterPanelProps {
  filters: CardFilters;
  choices: FilterChoices | null;
  change: (filters: CardFilters) => void;
}

export function CardFilterPanel({ filters, choices, change }: CardFilterPanelProps) {
  const set = (changed: Partial<CardFilters>) => change({ ...filters, ...changed });
  return (
    <div className="card-filter-panel">
      {CHOICE_FILTERS.map(({ key, label, choices: list }) => (
        <label key={key}>
          <span className="lbl">{label}</span>
          <select
            className="in"
            value={filters[key] === null ? ANY : CHOICE_MARK + filters[key]}
            onChange={(e) => set({ [key]: e.target.value === ANY ? null : e.target.value.slice(CHOICE_MARK.length) })}
          >
            <option value={ANY}>Any</option>
            {(choices?.[list] ?? []).map((choice) => (
              <option key={choice} value={CHOICE_MARK + choice}>
                {choice || "Not filled in"}
              </option>
            ))}
          </select>
        </label>
      ))}
      <Range label="Cost">
        <Amount cents={filters.cost_min_cents} label="Lowest cost" set={(cents) => set({ cost_min_cents: cents })} />
        <Amount cents={filters.cost_max_cents} label="Highest cost" set={(cents) => set({ cost_max_cents: cents })} />
      </Range>
      <Range label="Listed price">
        <Amount
          cents={filters.listed_price_min_cents}
          label="Lowest listed price"
          set={(cents) => set({ listed_price_min_cents: cents })}
        />
        <Amount
          cents={filters.listed_price_max_cents}
          label="Highest listed price"
          set={(cents) => set({ listed_price_max_cents: cents })}
        />
      </Range>
      <Range label="Purchased">
        <input
          className="in"
          type="date"
          aria-label="Purchased from"
          value={filters.purchased_from ?? ""}
          onChange={(e) => set({ purchased_from: e.target.value || null })}
        />
        <input
          className="in"
          type="date"
          aria-label="Purchased to"
          value={filters.purchased_to ?? ""}
          onChange={(e) => set({ purchased_to: e.target.value || null })}
        />
      </Range>
    </div>
  );
}

function Range({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <span className="lbl">{label}</span>
      <div className="card-filter-range">{children}</div>
    </div>
  );
}

interface AmountProps {
  label: string;
  cents: number | null;
  set: (cents: number | null) => void;
}

/** Shows the text as typed ("12." on the way to "12.50") until the filter is changed from outside ("Clear all"). */
function Amount({ label, cents, set }: AmountProps) {
  const [typed, setTyped] = useState("");
  const current = cents === null ? "" : (cents / 100).toFixed(2);
  return (
    <input
      className="in"
      inputMode="decimal"
      aria-label={label}
      placeholder={label.startsWith("Lowest") ? "From $" : "To $"}
      value={centsLimit(typed) === cents ? typed : current}
      onChange={(e) => {
        setTyped(e.target.value);
        set(centsLimit(e.target.value));
      }}
    />
  );
}
