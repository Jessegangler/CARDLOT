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
  sold_cents: number;
  /** Buys and trades. */
  bought: number;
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

/** What a show made (backend/cardlot/services/show_results.py). The recap (#235) reads the same figures. */
export interface ShowResults {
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
  /** After tax, minus what the cards cost, without `cards_without_cost`. */
  profit_cents: number;
  cards_without_cost: number;
  best_sale: { description: string; serial: string; price_cents: number; profit_cents: number } | null;
  best_pickup: { description: string; serial: string; cost_cents: number } | null;
  best_hour: { starts_at: string; sales: number; total_cents: number } | null;
  cash: { start_cents: number; expected_cents: number; counted_cents: number | null; difference_cents: number | null };
  /** Drafts that Jesse still has to post. */
  waiting_entries: number;
  money_to_arrive: Paid[];
  can_open_again: boolean;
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

export function startShow(showId: number, startCashCents: number): Promise<OpenShow> {
  return postJson<OpenShow>(`${SHOWS}/${showId}/start`, { start_cash_cents: startCashCents });
}

export function loadShow(showId: number): Promise<OpenShow> {
  return getJson<OpenShow>(`${SHOWS}/${showId}`);
}

export function loadResults(showId: number): Promise<ShowResults> {
  return getJson<ShowResults>(`${SHOWS}/${showId}/results`);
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
