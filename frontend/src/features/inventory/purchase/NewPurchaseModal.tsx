// New Purchase screen (flowchart page B1, section A: a normal purchase, one card or a few).
// Keeps its own form state because it is new work, not part of the ported mockup. The view model only opens and
// closes it. The rules (totals must match, journal lines) live in purchaseLogic.ts.
// BACKEND (B1 A): POST /api/bookkeeping/events/purchase. Not built yet, so Save only confirms on screen.

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import {
  PAYMENT_LABELS,
  buildPurchasePreview,
  formatCents,
  type PaymentMethod,
  type PurchaseCardInput,
} from "./purchaseLogic";

const BLANK_CARD: PurchaseCardInput = { description: "", price: "" };
const PAYMENT_ORDER: PaymentMethod[] = ["business_debit", "show_cash", "paypal", "partner_personal"];

export function NewPurchaseModal({ v }: ViewProps) {
  const [vendor, setVendor] = useState("");
  const [date, setDate] = useState("2026-12-21");
  const [payment, setPayment] = useState<PaymentMethod>("business_debit");
  const [cards, setCards] = useState<PurchaseCardInput[]>([{ ...BLANK_CARD }]);
  const [receiptCardTotal, setReceiptCardTotal] = useState("");
  const [shippingPaid, setShippingPaid] = useState("");
  const [salesTaxPaid, setSalesTaxPaid] = useState("");
  const [acceptsCertificate, setAcceptsCertificate] = useState(false);

  const preview = buildPurchasePreview({
    cards,
    receiptCardTotal,
    shippingPaid,
    salesTaxPaid,
    payment,
    vendorAcceptsResaleCertificate: acceptsCertificate,
  });
  const vendorMissing = vendor.trim() === "";

  const changeCard = (index: number, change: Partial<PurchaseCardInput>) =>
    setCards(cards.map((card, cardIndex) => (cardIndex === index ? { ...card, ...change } : card)));

  return (
    <div
      style={{
        position: "fixed",
        inset: "0",
        background: "rgba(20,26,43,.55)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: "40px 16px",
        overflowY: "auto",
        zIndex: "10",
      }}
    >
      <div className="card" style={{ width: "100%", maxWidth: "860px", padding: "24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 className="h2">New purchase</h2>
          <button className="btn2" onClick={v.closePurchase} aria-label="Close">
            ✕
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "14px",
            margin: "16px 0",
          }}
        >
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
            <span className="lbl">Payment method *</span>
            <select className="in" value={payment} onChange={(e) => setPayment(e.target.value as PaymentMethod)}>
              {PAYMENT_ORDER.map((method) => (
                <option key={method} value={method}>
                  {PAYMENT_LABELS[method]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="lbl">Cards bought</div>
        {cards.map((card, index) => (
          <div key={index} style={{ display: "flex", gap: "10px", margin: "8px 0", flexWrap: "wrap" }}>
            <input
              className="in"
              style={{ flex: "3 1 280px" }}
              value={card.description}
              onChange={(e) => changeCard(index, { description: e.target.value })}
              placeholder="Year, set, player, number, variation"
              aria-label={`Card ${index + 1} name`}
            />
            <input
              className="in"
              style={{ flex: "1 1 110px" }}
              value={card.price}
              onChange={(e) => changeCard(index, { price: e.target.value })}
              placeholder="Price paid"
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
          + Add another card
        </button>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: "14px",
            margin: "18px 0",
          }}
        >
          <label>
            <span className="lbl">Card total on the receipt *</span>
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
          <label style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <input
              type="checkbox"
              checked={acceptsCertificate}
              onChange={(e) => setAcceptsCertificate(e.target.checked)}
            />
            <span>This vendor accepts our resale certificate</span>
          </label>
        </div>

        <div className="lbl">What the app will post</div>
        <table style={{ width: "100%", borderCollapse: "collapse", margin: "8px 0 14px" }}>
          <tbody>
            {preview.lines.map((line, index) => (
              <tr key={index} style={{ borderBottom: "1px solid var(--line)" }}>
                <td style={{ padding: "6px 4px" }}>
                  {line.creditCents > 0 ? "Credit" : "Debit"} {line.account}
                </td>
                <td style={{ padding: "6px 4px", color: "var(--muted)" }}>{line.memo}</td>
                <td style={{ padding: "6px 4px", textAlign: "right" }}>
                  {formatCents(line.creditCents > 0 ? line.creditCents : line.debitCents)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {preview.problems.map((problem) => (
          <div key={problem} role="alert" style={{ color: "#d7263d", margin: "4px 0" }}>
            {problem}
          </div>
        ))}
        {preview.warnings.map((warning) => (
          <div key={warning} style={{ color: "#b26a00", margin: "4px 0" }}>
            {warning}
          </div>
        ))}

        <div style={{ display: "flex", gap: "10px", justifyContent: "flex-end", marginTop: "16px" }}>
          <button className="btn2" onClick={v.closePurchase}>
            Cancel
          </button>
          <button
            className="btn"
            disabled={!preview.canSave || vendorMissing}
            style={{ opacity: !preview.canSave || vendorMissing ? 0.5 : 1 }}
            onClick={() => v.savePurchase(cards.length, formatCents(preview.totalPaidCents))}
          >
            Save purchase
          </button>
        </div>
        {vendorMissing ? <div className="lbl" style={{ textAlign: "right" }}>Pick a vendor to save.</div> : null}
      </div>
    </div>
  );
}
