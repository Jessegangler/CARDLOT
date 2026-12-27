/** Events (#273): GET /api/events, and the parts of /api/card-shows that plan, start and add up a show. */

import { deleteJson, getJson, postJson, putJson } from "../../lib/apiClient";
import { loadOpenShow, openShow } from "../inventory/showMode/showModeApi";
import {
  browserShow,
  forgetBrowserShow,
  type EventState,
  type OpenShow,
  type ShowPayment,
  type UnfinishedEntry,
} from "../inventory/showMode/showModeLogic";
import type { PaymentMethod } from "../inventory/purchase/purchaseLogic";

const SHOWS = "/api/card-shows";

export interface EventRow {
  type: "card_show" | "whatnot";
  id: number;
  name: string;
  date: string;
  place: string;
  state: EventState;
  /** Buyers at a card show, cards on a stream. */
  sales: number;
  /** Left out for someone who may not see it (#582). */
  sold_cents?: number;
  /** Buys and trades. */
  bought: number;
  /** Only on the calendar so far (#150): then `id` is 0. */
  calendar_event_id?: number | null;
}

export interface Plan {
  name: string;
  show_date: string;
  place: string;
}

export interface Paid<Method = ShowPayment> {
  payment_method: Method;
  count: number;
  cents: number;
}

/** An expense in the books that paid for the table (backend/cardlot/services/show_table_fee.py). */
export interface TableFee {
  entry_id: number;
  entry_date: string;
  reference: string;
  cents: number;
}

/** What a show made (backend/cardlot/services/show_results.py). The recap (#235) reads the same figures. */
export interface ShowResults {
  show_id: number;
  name: string;
  show_date: string;
  place: string;
  people: number;
  sales: {
    count: number;
    cards: number;
    from_inventory: number;
    from_pile: number;
    total_cents: number;
    tax_cents: number;
    net_cents: number;
    paid: Paid[];
  };
  /** On sales of this show, whenever they were given. `sales` stays what it was on the day. */
  refunds: { count: number; total_cents: number; left_cents: number } | null;
  buys: { count: number; cards: number; total_cents: number; paid: Paid<PaymentMethod>[] };
  trades: {
    count: number;
    cards_out: number;
    cards_in: number;
    even: number;
    they_paid: number;
    we_paid: number;
    cash_in_cents: number;
    cash_out_cents: number;
    value_out_cents: number;
    tax_cents: number;
  };
  /** After tax and refunds, minus what the cards cost, without `cards_without_cost`. Before the table fee. */
  profit_cents: number;
  /** Once someone linked it. This, `cash`, `waiting_entries` and `money_to_arrive` come from the books, so they are left
   * out for someone who may not see those (#582). */
  table_fee?: TableFee | null;
  cards_without_cost: number;
  best_sale: { description: string; serial: string; price_cents: number; profit_cents: number } | null;
  best_pickup: { description: string; serial: string; cost_cents: number } | null;
  best_hour: { starts_at: string; sales: number; total_cents: number } | null;
  cash?: { start_cents: number; expected_cents: number; counted_cents: number | null; difference_cents: number | null };
  /** Entries that wait for the final OK. At 0, a finished show is in the books. */
  waiting_entries?: number;
  money_to_arrive?: Paid[];
  can_open_again: boolean;
  /** The finished show before this one. */
  previous_show_id: number | null;
}

/** On now first, then coming up, then done. A show still kept in this browser goes to the server first. */
export async function loadEvents(): Promise<EventRow[]> {
  const kept = browserShow();
  if (kept) {
    const open = await loadOpenShow();
    // With another show open it waits until that one is finished.
    if (!open || open.client_id === kept.client_id) {
      await openShow(kept);
      forgetBrowserShow();
    }
  }
  return getJson<EventRow[]>("/api/events");
}

export function planShow(clientId: string, plan: Plan): Promise<OpenShow> {
  return postJson<OpenShow>(`${SHOWS}/plan`, { client_id: clientId, ...plan });
}

export function changePlan(showId: number, plan: Plan): Promise<OpenShow> {
  return putJson<OpenShow>(`${SHOWS}/${showId}`, plan);
}

export function dropPlan(showId: number): Promise<unknown> {
  return deleteJson(`${SHOWS}/${showId}`);
}

/** Whose sales tax the show charges (#431). An empty state is the business's own. */
export function setTaxPlace(showId: number, state: string, place: string): Promise<OpenShow> {
  return putJson<OpenShow>(`${SHOWS}/${showId}/tax-place`, { state, place });
}

/** Without cash it is a shopping trip: there is no box to count. */
export function startShow(showId: number, startCashCents: number | null): Promise<OpenShow> {
  return postJson<OpenShow>(`${SHOWS}/${showId}/start`, { start_cash_cents: startCashCents });
}

export function loadShow(showId: number): Promise<OpenShow> {
  return getJson<OpenShow>(`${SHOWS}/${showId}`);
}

export function loadResults(showId: number): Promise<ShowResults> {
  return getJson<ShowResults>(`${SHOWS}/${showId}/results`);
}

/** The expenses that may be the show's table fee, the nearest by date first. */
export function loadTableFees(showId: number): Promise<TableFee[]> {
  return getJson<TableFee[]>(`${SHOWS}/${showId}/table-fees`);
}

/** Null takes the link away. The expense itself stays as it is. */
export function linkTableFee(showId: number, entryId: number | null): Promise<ShowResults> {
  return putJson<ShowResults>(`${SHOWS}/${showId}/table-fee`, { entry_id: entryId });
}

/** What one entry, or the whole show, adds to an account, by a plain name. Below zero it takes away. */
export interface BookingPart {
  label: string;
  cents: number;
}

/** What a show puts in the books (backend/cardlot/services/show_booking.py). */
export interface Booking {
  /** `client_id` is that of the sale, buy or trade. The cash count has none. */
  entries: { client_id: string; what: string; parts: BookingPart[] }[];
  totals: BookingPart[];
  booked: boolean;
  /** Sent back with the OK, so it only counts for what was on the screen. */
  version: string;
}

export function loadBooking(showId: number): Promise<Booking> {
  return getJson<Booking>(`${SHOWS}/${showId}/booking`);
}

/** The final OK: everything goes into the books, or nothing. */
export function bookShow(showId: number, version: string): Promise<Booking> {
  return postJson<Booking>(`${SHOWS}/${showId}/book`, { version });
}

/** The show that is on, and the `finished` ones that wait for the final OK. */
export function loadShowsToWrapUp(): Promise<
  { show_id: number; name: string; show_date: string; finished: boolean }[]
> {
  return getJson(`${SHOWS}/to-wrap-up`);
}

/** A finished card show that is in the books: its recap can be played (#235). */
export interface WrappedShow {
  id: number;
  name: string;
  date: string;
}

/** The latest first. */
export async function loadWrappedShows(): Promise<WrappedShow[]> {
  const [events, waiting] = await Promise.all([getJson<EventRow[]>("/api/events"), loadShowsToWrapUp()]);
  const notYet = new Set(waiting.map((show) => show.show_id));
  return events.filter((event) => event.type === "card_show" && event.state === "done" && !notYet.has(event.id));
}

/** What is typed so far. Refused once another device took it over, unless this one takes it over. */
export function saveDraft(
  showId: number,
  clientId: string,
  {
    kind,
    content,
    device_id,
    device,
    take_over = false,
  }: Omit<UnfinishedEntry, "client_id" | "by"> & { take_over?: boolean },
): Promise<unknown> {
  const body = { kind, content, device_id, device, take_over };
  return putJson(`${SHOWS}/${showId}/drafts/${encodeURIComponent(clientId)}`, body);
}

export function dropDraft(showId: number, clientId: string, deviceId: string): Promise<unknown> {
  const device = encodeURIComponent(deviceId);
  return deleteJson(`${SHOWS}/${showId}/drafts/${encodeURIComponent(clientId)}?device_id=${device}`);
}
