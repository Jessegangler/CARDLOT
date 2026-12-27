/** The one list of a card show (#273, Part 2): every sale, buy and trade, newest first. Pure functions. */

import { paymentName } from "../../lib/moneyAccounts";
import { serverTime } from "../../lib/serverTime";
import { BUY_PAYMENT_LABELS, vendorName } from "../inventory/showMode/buyLogic";
import { lineName } from "../inventory/showMode/saleLogic";
import {
  SHOW_PAYMENT_LABELS,
  type Change,
  type OpenShow,
  type ShowBuy,
  type ShowSale,
} from "../inventory/showMode/showModeLogic";

export type Kind = "sold" | "bought" | "they_paid" | "we_paid" | "even";

export const KIND_LABELS: Record<Kind, string> = {
  sold: "Sold",
  bought: "Bought",
  they_paid: "Trade, they paid us",
  we_paid: "Trade, we paid them",
  even: "Even swap",
};

export interface ListRow {
  id: string;
  kind: Kind;
  at: string;
  /** What we sold, or what we got. */
  cards: string[];
  /** In a trade, our cards that went out. */
  gave: string[];
  /** Ours, for the ones in the inventory. */
  known: { serial: string; description: string }[];
  person: string;
  cents: number;
  paid: string;
  /** One of our cards was Listed, so it may still be on eBay. */
  wasListed: boolean;
  changes: Change[];
  entry: ShowSale | ShowBuy;
}

/** Changes with every sale, buy, trade, change, undo and count, so what was added up from them is loaded again. */
export function showVersion(show: OpenShow): string {
  const ids = [...show.sales, ...(show.buys ?? [])].map((one) => one.client_id);
  return [show.counted_cash_cents, show.expected_cash_cents, ...ids].join();
}

export function rowsOf(show: OpenShow): ListRow[] {
  return [...show.sales.map(saleRow), ...(show.buys ?? []).map(buyRow)].sort(
    (a, b) => serverTime(b.at).getTime() - serverTime(a.at).getTime(),
  );
}

function saleRow(sale: ShowSale): ListRow {
  return {
    id: sale.client_id,
    kind: "sold",
    at: sale.at,
    cards: sale.lines.map(lineName),
    gave: [],
    known: sale.lines.flatMap(({ serial, description }) => (serial ? { serial, description } : [])),
    person: sale.buyer,
    cents: sale.total_cents,
    paid: paymentName(sale.payment_method, SHOW_PAYMENT_LABELS),
    wasListed: sale.lines.some((line) => line.was_listed),
    changes: sale.changes,
    entry: sale,
  };
}

function buyRow(buy: ShowBuy): ListRow {
  const kind = !buy.cards_out.length
    ? "bought"
    : buy.received_cents
      ? "they_paid"
      : buy.price_cents
        ? "we_paid"
        : "even";
  const small = lineName({ count: buy.pile_count || 1, description: buy.description });
  return {
    id: buy.client_id,
    kind,
    at: buy.at,
    cards: buy.cards.length ? buy.cards.map((card) => card.description) : [small],
    gave: buy.cards_out.map((card) => card.description),
    known: buy.cards_out.map(({ serial, description }) => ({ serial, description })),
    person: vendorName(buy),
    cents: buy.received_cents || buy.price_cents,
    paid: kind === "even" ? "no cash" : paymentName(buy.payment_method, BUY_PAYMENT_LABELS),
    wasListed: buy.cards_out.some((card) => card.was_listed),
    changes: buy.changes,
    entry: buy,
  };
}

/** `text` is looked for in the person, the cards and their numbers. */
export function filterRows(rows: ListRow[], kind: Kind | "", text: string): ListRow[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    const all = [row.person, ...row.cards, ...row.gave, ...row.known.map(({ serial }) => serial)]
      .join(" ")
      .toLowerCase();
    return (!kind || row.kind === kind) && words.every((word) => all.includes(word));
  });
}
