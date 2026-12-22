/** History from the server: GET /api/audit-log, one page at a time (backend/cardlot/routes/history.py). */

import { useEffect, useState } from "react";
import { getJson } from "../../../lib/apiClient";
import { serverTime } from "../../../lib/serverTime";
import { useLoad } from "../../bookkeeping/useLoad";
import type { HistoryEvent } from "./historyLogic";

const HISTORY = "/api/audit-log";
const PAGE_SIZE = 100;
/** Long enough to finish a word, so a search isn't sent for every letter. */
const TYPING_PAUSE_MS = 300;

/** Empty means all. `from` and `to` are days, "2026-12-20", both included. */
export interface HistoryQuery {
  q?: string;
  who?: string;
  area?: string;
  from?: string;
  to?: string;
}

interface ServerPage {
  events: {
    id: number;
    at: string;
    who: string;
    area: string;
    text: string;
    card_show_id: number | null;
    recap: boolean;
  }[];
  total: number;
  area_counts: Record<string, number>;
  people: string[];
}

export interface HistoryPage {
  events: HistoryEvent[];
  /** How many events the query finds, more than are loaded so far. */
  total: number;
  /** By area, as if no area was asked for. */
  areaCounts: Record<string, number>;
  /** Everyone who has done something, whatever the query. */
  people: string[];
}

export async function loadHistory(query: HistoryQuery, limit = PAGE_SIZE, before = ""): Promise<HistoryPage> {
  const page = await getJson<ServerPage>(`${HISTORY}?${toParams(query, limit, before)}`);
  return {
    events: page.events.map((event) => ({
      id: String(event.id),
      ts: localStamp(serverTime(event.at)),
      cat: event.area,
      who: event.who,
      text: event.text,
      cardShowId: event.card_show_id,
      recap: event.recap,
    })),
    total: page.total,
    areaCounts: page.area_counts,
    people: page.people,
  };
}

/** Loads again when the query changes; `loadMore` adds the next, older page. */
export function useHistory(query: HistoryQuery) {
  const key = useSettled(JSON.stringify(query));
  const first = useLoad(() => loadHistory(JSON.parse(key) as HistoryQuery), key);
  const [older, setOlder] = useState<{ after: HistoryPage | null; events: HistoryEvent[] }>({
    after: null,
    events: [],
  });
  const [error, setError] = useState("");
  const events = [...(first.data?.events ?? []), ...(older.after === first.data ? older.events : [])];

  const loadMore = async () => {
    setError("");
    try {
      const next = await loadHistory(JSON.parse(key) as HistoryQuery, PAGE_SIZE, events[events.length - 1].id);
      setOlder({ after: first.data, events: [...events.slice(first.data?.events.length), ...next.events] });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load more.");
    }
  };
  return { page: first.data, events, loading: first.loading, error: first.error || error, loadMore };
}

function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), TYPING_PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [value]);
  return settled;
}

function toParams({ q, who, area, from, to }: HistoryQuery, limit: number, before: string): URLSearchParams {
  const params = { q, who, area, since: from && midnight(from, 0), until: to && midnight(to, 1), before };
  const given = Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1]));
  return new URLSearchParams([...given, ["limit", String(limit)]]);
}

/** The moment a day starts here, `daysLater` days on, for the server's clock. */
function midnight(day: string, daysLater: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, month - 1, date + daysLater).toISOString();
}

/** "2026-12-20 15:12", in this computer's time. */
function localStamp(time: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = [time.getFullYear(), pad(time.getMonth() + 1), pad(time.getDate())].join("-");
  return `${day} ${pad(time.getHours())}:${pad(time.getMinutes())}`;
}
