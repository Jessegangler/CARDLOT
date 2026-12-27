// The filter panel, for the card database and Inventory analytics: sports as balls, lists to tick, patches for what is
// special about a card, and ranges for money and dates. Every filter set must match.

import { useState, type ReactNode } from "react";
import { can } from "../../../lib/whoIsIn";
import { sportIcon } from "./cardEditLogic";
import {
  FLAG_FILTERS,
  LIST_FILTERS,
  NO_CHOICES,
  NOT_FILLED_IN,
  centsLimit,
  choiceWords,
  isWorthShowing,
  nextFlag,
} from "./cardTableLogic";
import type { CardFilters, FilterChoices } from "./cardsApi";
import "./cardFilters.css";
import { FilterPicker } from "./FilterPicker";

interface CardFilterPanelProps {
  filters: CardFilters;
  choices: FilterChoices | null;
  change: (filters: CardFilters) => void;
}

const FLAG_WORDS = new Map<boolean | null, string>([
  [null, "any"],
  [true, "yes"],
  [false, "no"],
]);
const DATES = [
  { label: "Bought", from: "purchased_from", to: "purchased_to" },
  { label: "Listed", from: "listed_from", to: "listed_to" },
] as const;

export function CardFilterPanel({ filters, choices, change }: CardFilterPanelProps) {
  const set = (changed: Partial<CardFilters>) => change({ ...filters, ...changed });
  const offered = choices ?? NO_CHOICES;
  const extras = [...new Set([...(offered.extra_fields ?? []), ...(filters.extra_field ? [filters.extra_field] : [])])];
  const toggleSport = (sport: string) =>
    set({
      sport: filters.sport.includes(sport) ? filters.sport.filter((each) => each !== sport) : [...filters.sport, sport],
    });
  return (
    <div className="card-filter-panel">
      <div className="card-filter-line">
        {[...new Set([...offered.sports, ...filters.sport])].map((sport) => (
          <button
            key={sport}
            className={filters.sport.includes(sport) ? "card-filter-ball on" : "card-filter-ball"}
            aria-pressed={filters.sport.includes(sport)}
            aria-label={sport || `Sport ${NOT_FILLED_IN.toLowerCase()}`}
            title={sport || NOT_FILLED_IN}
            onClick={() => toggleSport(sport)}
          >
            <span>{sport ? sportIcon(sport) : "?"}</span>
          </button>
        ))}
        <span className="card-filter-split" />
        {FLAG_FILTERS.map(({ key, label }) => (
          <button
            key={key}
            className={`card-filter-patch ${FLAG_WORDS.get(filters[key])}`}
            aria-label={`${label}: ${FLAG_WORDS.get(filters[key])}`}
            title="Click once for only these, twice for none of these"
            onClick={() => set({ [key]: nextFlag(filters[key]) })}
          >
            {filters[key] === false ? `No ${label.toLowerCase()}` : label}
          </button>
        ))}
      </div>
      <div className="card-filter-pickers">
        {LIST_FILTERS.filter(
          ({ key, choices: list }) => key !== "sport" && isWorthShowing(key, offered[list] ?? [], filters[key]),
        ).map(({ key, label, choices: list }) => (
          <FilterPicker
            key={key}
            label={label}
            choices={offered[list] ?? []}
            picked={filters[key]}
            words={(value) => choiceWords(key, value)}
            change={(picked) => set({ [key]: picked })}
          />
        ))}
      </div>
      <div className="card-filter-ranges">
        {can("see_cost") ? (
          <Range label="Cost">
            <Amount
              cents={filters.cost_min_cents}
              label="Lowest cost"
              set={(cents) => set({ cost_min_cents: cents })}
            />
            <Amount
              cents={filters.cost_max_cents}
              label="Highest cost"
              set={(cents) => set({ cost_max_cents: cents })}
            />
          </Range>
        ) : null}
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
        {DATES.map(({ label, from, to }) => (
          <Range key={label} label={label}>
            {[from, to].map((key) => (
              <input
                key={key}
                className="in"
                type="date"
                aria-label={`${label} ${key === from ? "from" : "to"}`}
                value={filters[key] ?? ""}
                onChange={(e) => set({ [key]: e.target.value || null })}
              />
            ))}
          </Range>
        ))}
        {extras.length || filters.extra_contains ? (
          <Range label="Extra field from a spreadsheet">
            <select
              className="in"
              aria-label="Extra field"
              value={filters.extra_field ?? ""}
              onChange={(e) => set({ extra_field: e.target.value || null })}
            >
              <option value="">Any of them</option>
              {extras.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <input
              className="in"
              aria-label="Extra field contains"
              placeholder="Contains"
              value={filters.extra_contains ?? ""}
              onChange={(e) => set({ extra_contains: e.target.value || null })}
            />
          </Range>
        ) : null}
      </div>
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
