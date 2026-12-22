/**
 * Show mode requests (field names from backend/cardlot/routes/events.py and routes/inventory.py):
 * GET /api/inventory/cards/by-serial/{serial} to find the card being sold,
 * POST /api/bookkeeping/events/purchase for each buy (paid from show cash, one card),
 * POST /api/bookkeeping/events/show-sales at close (`ShowSalesIn`), or /show-cash-count if nothing was sold.
 * BACKEND (B4 B): every buyer is taken as Michigan (the server's default); out-of-state buyers at a show are rare.
 */

import { getJson, postJson } from "../../../lib/apiClient";
import { buildPurchaseRequest, postPurchase } from "../purchase/purchaseApi";
import { formatCents } from "../purchase/purchaseLogic";
import { showTotals, type OpenShow } from "./showModeLogic";

export interface FoundCard {
  id: number;
  serial: string;
  description: string;
  status: string;
}

export function findCard(serial: string): Promise<FoundCard> {
  return getJson<FoundCard>(`/api/inventory/cards/by-serial/${encodeURIComponent(serial.trim().toUpperCase())}`);
}

/** Books one card bought at the show, paid from show cash. `lot` is "" for the first card from a vendor. */
export async function bookBuy(
  show: OpenShow,
  buy: { description: string; priceCents: number; vendor: string; lot: string },
): Promise<{ entryId: number; cardId: number }> {
  const { description, priceCents, vendor, lot } = buy;
  const price = formatCents(priceCents);
  const response = await postPurchase(
    buildPurchaseRequest({
      entryDate: show.date,
      reference: `Bought at ${show.name} from ${vendor}`,
      lot,
      cards: [{ description, price }],
      receiptCardTotal: price,
      shippingPaid: "",
      salesTaxPaid: "",
      payment: "show_cash",
      partner: "lucas",
      personalChoice: null,
      vendorAcceptsResaleCertificate: false,
    }),
  );
  return { entryId: response.entry.id, cardId: response.cards[0].id };
}

/** Closes the show: all sales and the cash count in one entry, or only the count when nothing was sold. */
export function closeShowOnServer(show: OpenShow, countedCashCents: number): Promise<unknown> {
  const common = {
    entry_date: show.date,
    reference: `Show: ${show.name}`,
    expected_cash_cents: showTotals(show).expectedCashCents,
    counted_cash_cents: countedCashCents,
    post_now: false,
  };
  if (show.sales.length === 0) return postJson("/api/bookkeeping/events/show-cash-count", common);
  return postJson("/api/bookkeeping/events/show-sales", {
    ...common,
    sales: show.sales.map((sale) => ({
      card_id: sale.cardId,
      price_cents: sale.priceCents,
      payment_method: sale.payment,
    })),
  });
}
