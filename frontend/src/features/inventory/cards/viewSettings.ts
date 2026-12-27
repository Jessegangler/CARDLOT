/**
 * How this person set up the inventory database: their filters, status tab and columns, kept with their login
 * (GET and PUT /api/users/me/views/inventory). The server keeps whatever it is sent, so what comes back is checked
 * here: a filter or column that no longer exists is left out.
 */

import { getJson, putJson } from "../../../lib/apiClient";
import { can } from "../../../lib/whoIsIn";
import type { CardFilters } from "./cardsApi";
import { FLAG_FILTERS, LIST_FILTERS, NO_FILTERS, VIEWS } from "./cardTableLogic";
import { cleanColumns, type ColumnKey } from "./columns";

const PATH = "/api/users/me/views/inventory";
const SAVE_PAUSE_MS = 500;
const DEFAULT_VIEW = "in_stock";
const AMOUNTS = ["cost_min_cents", "cost_max_cents", "listed_price_min_cents", "listed_price_max_cents"] as const;
const EXTRAS = ["extra_field", "extra_contains"] as const;
const DAYS = ["purchased_from", "purchased_to", "listed_from", "listed_to"] as const;

export interface ViewSettings {
  filters: CardFilters;
  view: string;
  columns: ColumnKey[];
}

const mayFilter = (key: string) => can("see_cost") || !(key.startsWith("cost_") || key.startsWith("extra_"));

type Saved = Record<string, unknown>;

export function cleanSettings(saved: unknown): ViewSettings {
  const { filters, view, columns } = asRecord(saved);
  return {
    filters: cleanFilters(asRecord(filters)),
    view: VIEWS.some(({ key }) => key === view) ? (view as string) : DEFAULT_VIEW,
    columns: cleanColumns(columns),
  };
}

function asRecord(value: unknown): Saved {
  return typeof value === "object" && value !== null ? (value as Saved) : {};
}

/** Without the filters that ask for a cost, for someone who may not see it: the server refuses those (#582). */
function cleanFilters(saved: Saved): CardFilters {
  const filters = { ...NO_FILTERS };
  for (const { key } of LIST_FILTERS) {
    const values = saved[key];
    if (Array.isArray(values)) filters[key] = values.filter((value) => typeof value === "string");
  }
  for (const { key } of FLAG_FILTERS) if (typeof saved[key] === "boolean") filters[key] = saved[key];
  for (const key of AMOUNTS) if (mayFilter(key) && Number.isInteger(saved[key])) filters[key] = saved[key] as number;
  for (const key of DAYS) if (/^\d{4}-\d{2}-\d{2}$/.test(String(saved[key]))) filters[key] = saved[key] as string;
  for (const key of EXTRAS) if (mayFilter(key) && typeof saved[key] === "string") filters[key] = saved[key] || null;
  return filters;
}

export async function loadViewSettings(): Promise<ViewSettings> {
  return cleanSettings(await getJson<unknown>(PATH));
}

export interface Saver {
  /** Saves a moment after the last change, so typing an amount is one save. */
  change: (changed: Partial<ViewSettings>) => void;
  /** Saves what is still waiting. */
  flush: () => void;
}

export function makeSaver(start: ViewSettings, onProblem: (message: string) => void): Saver {
  let settings = start;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last: Promise<unknown> = Promise.resolve();
  const send = () => {
    timer = null;
    const body = settings;
    // One after the other, so an older save can't land on top of a newer one.
    last = last
      .then(() => putJson(PATH, body))
      .then(
        () => onProblem(""),
        () => onProblem("Your filters and columns could not be saved."),
      );
  };
  return {
    change: (changed) => {
      settings = { ...settings, ...changed };
      if (timer) clearTimeout(timer);
      timer = setTimeout(send, SAVE_PAUSE_MS);
    },
    flush: () => {
      if (!timer) return;
      clearTimeout(timer);
      send();
    },
  };
}
