// New Purchase screen (flowchart page B1, section A: a normal purchase, one card or a few; section B: a bulk lot,
// one price for many cards, where cheap similar cards become one group row with a count and a total).
// Keeps its own form state because it is new work, not part of the ported mockup. The view model only opens and
// closes it. The rules (totals must match, journal lines) live in purchaseLogic.ts; the request to the server
// lives in purchaseApi.ts.
// Save posts to POST /api/bookkeeping/events/purchase. Saved by Jesse, it is posted at once (so Reconcile can match
// the Venmo or PayPal line); saved by anyone else, it waits as a Draft for Jesse.
// BACKEND (B1 A): the vendor is typed as text, but the server takes a `vendor_id`. A contacts lookup is needed
// before the vendor can be sent. Until then `vendor_id` is null and the vendor name goes in `reference`.
// The receipt (optional) goes after the purchase, to the new entry's id. If only the receipt fails, the purchase is
// kept (saving again would book it twice) and the message says so.
// BACKEND (B1 B): a partly entered lot (some cards held as "not yet entered" cost) has no endpoint yet.

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { ApiError } from "../../../lib/apiClient";
import { attachReceipt } from "../../../lib/receiptsApi";
import "../inventory.css";
import { buildPurchaseRequest, postPurchase } from "./purchaseApi";
import {
  PARTNER_LABELS,
  PAYMENT_LABELS,
  buildPurchasePreview,
  formatCents,
  type PartnerName,
  type PaymentMethod,
  type PersonalPaymentChoice,
  type PurchaseCardInput,
} from "./purchaseLogic";

const BLANK_CARD: PurchaseCardInput = { description: "", price: "" };
const PAYMENT_ORDER: PaymentMethod[] = ["bank", "show_cash", "paypal", "venmo", "zelle", "partner_personal"];
type PurchaseType = "cards" | "bulk_lot";
const PARTNER_ORDER: PartnerName[] = ["jesse", "lucas", "jaren"];

/** Today's date on this device, as YYYY-MM-DD (the format a date input and the server both use). */
function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function NewPurchaseModal({ v }: ViewProps) {
  const [purchaseType, setPurchaseType] = useState<PurchaseType>("cards");
  const [vendor, setVendor] = useState("");
  const [lot, setLot] = useState("");
  const [date, setDate] = useState(todayLocal);
  const [payment, setPayment] = useState<PaymentMethod>("bank");
  const [partner, setPartner] = useState<PartnerName>("lucas");
  const [personalChoice, setPersonalChoice] = useState<PersonalPaymentChoice>(null);
  const [cards, setCards] = useState<PurchaseCardInput[]>([{ ...BLANK_CARD }]);
  const [receiptCardTotal, setReceiptCardTotal] = useState("");
  const [shippingPaid, setShippingPaid] = useState("");
  const [salesTaxPaid, setSalesTaxPaid] = useState("");
  const [acceptsCertificate, setAcceptsCertificate] = useState(false);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const form = {
    cards,
    receiptCardTotal,
    shippingPaid,
    salesTaxPaid,
    payment,
    partner,
    personalChoice,
    vendorAcceptsResaleCertificate: acceptsCertificate,
  };
  const preview = buildPurchasePreview(form);
  const vendorMissing = vendor.trim() === "";
  const cannotSave = !preview.canSave || vendorMissing || saving;

  const isBulk = purchaseType === "bulk_lot";
  const changeType = (type: PurchaseType) => {
    setPurchaseType(type);
    // Single cards have no group counts, so clear any typed while this was a bulk lot.
    if (type === "cards") setCards(cards.map((card) => ({ description: card.description, price: card.price })));
  };

  const changeCard = (index: number, change: Partial<PurchaseCardInput>) =>
    setCards(cards.map((card, cardIndex) => (cardIndex === index ? { ...card, ...change } : card)));

  const save = async () => {
    setSaving(true);
    setServerError(null);
    try {
      const response = await postPurchase(
        buildPurchaseRequest(
          { ...form, entryDate: date, reference: `Purchase from ${vendor.trim()}`, lot },
          v.role === "approver",
        ),
      );
      let receiptProblem: string | null = null;
      if (receipt) {
        try {
          await attachReceipt(response.entry.id, receipt);
        } catch (error) {
          receiptProblem = error instanceof ApiError ? error.message : "The receipt did not upload.";
        }
      }
      const warnings = [...response.warnings];
      if (receiptProblem) warnings.push(`The receipt did not save: ${receiptProblem}`);
      v.savePurchase(response.cards.length, formatCents(preview.totalPaidCents), warnings);
    } catch (error) {
      // Keep the screen open so nothing typed is lost. The server's own words say what to fix.
      setServerError(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
      setSaving(false);
    }
  };

  return (
    <div className="purchase-overlay">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">{isBulk ? "Buy cards: a collection or bulk lot" : "Buy cards"}</h2>
          <button className="btn2" onClick={v.closePurchase} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="purchase-grid">
          <label>
            <span className="lbl">Purchase type *</span>
            <select className="in" value={purchaseType} onChange={(e) => changeType(e.target.value as PurchaseType)}>
              <option value="cards">Single cards</option>
              <option value="bulk_lot">Bulk lot (one price for many cards)</option>
            </select>
          </label>
          <label>
            <span className="lbl">Vendor *</span>
            <input
              className="in"
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
              placeholder="Pick or add a contact"
            />
          </label>
          <label>
            <span className="lbl">Date *</span>
            <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            <span className="lbl">Lot name</span>
            <input
              className="in"
              value={lot}
              onChange={(e) => setLot(e.target.value)}
              placeholder="Optional: follows it in the lot tracker"
            />
          </label>
          <label>
            <span className="lbl">Payment method *</span>
            <select className="in" value={payment} onChange={(e) => setPayment(e.target.value as PaymentMethod)}>
              {PAYMENT_ORDER.map((method) => (
                <option key={method} value={method}>
                  {PAYMENT_LABELS[method]}
                </option>
              ))}
            </select>
          </label>
          {payment === "partner_personal" ? (
            <>
              <label>
                <span className="lbl">Which partner paid *</span>
                <select className="in" value={partner} onChange={(e) => setPartner(e.target.value as PartnerName)}>
                  {PARTNER_ORDER.map((name) => (
                    <option key={name} value={name}>
                      {PARTNER_LABELS[name]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className="lbl">Pay back, or add to capital? *</span>
                <select
                  className="in"
                  value={personalChoice ?? ""}
                  onChange={(e) => setPersonalChoice((e.target.value || null) as PersonalPaymentChoice)}
                >
                  <option value="">Pick one</option>
                  <option value="pay_back">Pay them back</option>
                  <option value="add_to_capital">Add to their capital</option>
                </select>
              </label>
            </>
          ) : null}
        </div>

        <div className="lbl">{isBulk ? "Valuable cards one per row. Group cheap similar cards." : "Cards bought"}</div>
        {cards.map((card, index) => (
          <div key={index} className="purchase-card-row">
            <input
              className="in purchase-card-name"
              value={card.description}
              onChange={(e) => changeCard(index, { description: e.target.value })}
              placeholder={isBulk ? "Card, or a group such as 2024 Topps base" : "Year, set, player, number, variation"}
              aria-label={`Card ${index + 1} name`}
            />
            {isBulk ? (
              <input
                className="in purchase-card-count"
                value={card.count ?? ""}
                onChange={(e) => changeCard(index, { count: e.target.value })}
                placeholder="Count (1)"
                inputMode="numeric"
                aria-label={`Card ${index + 1} count`}
              />
            ) : null}
            <input
              className="in purchase-card-price"
              value={card.price}
              onChange={(e) => changeCard(index, { price: e.target.value })}
              placeholder={isBulk ? "Cost (group total)" : "Price paid"}
              aria-label={`Card ${index + 1} price`}
            />
            <button
              className="btn2"
              onClick={() => setCards(cards.filter((_, cardIndex) => cardIndex !== index))}
              disabled={cards.length === 1}
              aria-label={`Remove card ${index + 1}`}
            >
              Remove
            </button>
          </div>
        ))}
        <button className="btn2" onClick={() => setCards([...cards, { ...BLANK_CARD }])}>
          {isBulk ? "+ Add a card or group" : "+ Add another card"}
        </button>

        <div className="purchase-grid narrow">
          <label>
            <span className="lbl">{isBulk ? "Total paid for the lot *" : "Card total on the receipt *"}</span>
            <input
              className="in"
              value={receiptCardTotal}
              onChange={(e) => setReceiptCardTotal(e.target.value)}
              placeholder="$0.00"
            />
          </label>
          <label>
            <span className="lbl">Shipping paid</span>
            <input
              className="in"
              value={shippingPaid}
              onChange={(e) => setShippingPaid(e.target.value)}
              placeholder="$0.00"
            />
          </label>
          <label>
            <span className="lbl">Sales tax paid</span>
            <input
              className="in"
              value={salesTaxPaid}
              onChange={(e) => setSalesTaxPaid(e.target.value)}
              placeholder="$0.00"
            />
          </label>
          <label className="purchase-check">
            <input
              type="checkbox"
              checked={acceptsCertificate}
              onChange={(e) => setAcceptsCertificate(e.target.checked)}
            />
            <span>This vendor accepts our resale certificate</span>
          </label>
          <label>
            <span className="lbl">Receipt photo</span>
            <input
              className="in"
              type="file"
              accept="image/*,application/pdf"
              capture="environment"
              onChange={(e) => setReceipt(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>

        <div className="lbl">What the app will post</div>
        <table className="purchase-lines">
          <tbody>
            {preview.lines.map((line, index) => (
              <tr key={index}>
                <td>
                  {line.creditCents > 0 ? "Credit" : "Debit"} {line.account}
                </td>
                <td className="memo">{line.memo}</td>
                <td className="amount">{formatCents(line.creditCents > 0 ? line.creditCents : line.debitCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {preview.problems.map((problem) => (
          <div key={problem} role="alert" className="purchase-error">
            {problem}
          </div>
        ))}
        {preview.warnings.map((warning) => (
          <div key={warning} className="purchase-warning">
            {warning}
          </div>
        ))}
        {serverError ? (
          <div role="alert" className="purchase-error">
            {serverError}
          </div>
        ) : null}

        <div className="purchase-actions">
          <button className="btn2" onClick={v.closePurchase}>
            Cancel
          </button>
          <button className="btn" disabled={cannotSave} onClick={save}>
            {saving ? "Saving…" : "Save purchase"}
          </button>
        </div>
        {vendorMissing ? <div className="lbl purchase-hint">Pick a vendor to save.</div> : null}
      </div>
    </div>
  );
}
