// New Purchase screen (flowchart page B1, section A: a normal purchase, one card or a few; section B: a bulk lot,
// one price for many cards, where cheap similar cards become one group row with a count and a total).
// Keeps its own form state because it is new work, not part of the ported mockup. The view model only opens and
// closes it. The rules (totals must match, journal lines) live in purchaseLogic.ts; the request to the server
// lives in purchaseApi.ts.
// Save posts to POST /api/bookkeeping/events/purchase. Saved by Jesse, it is posted at once (so Reconcile can match
// the Venmo or PayPal line); saved by anyone else, it waits as a Draft for Jesse.
// The vendor is typed as text: `vendor_id` stays null and the name goes in `reference`.
// Several cards bought together are a lot named after the vendor and numbered (nextLotName in purchaseLogic.ts), for
// the lot tracker.
// "Save and resell" saves the same way, then opens Sabo's eBay seller assistant on the new cards. It stays dim until
// every card has what eBay needs (resellLogic.ts). It lists nothing itself: a person clicks List there.
// The card boxes and scanning are in ../addCards. Card pictures are saved after the purchase, like the receipt.
// The receipt (optional) goes after the purchase, to the new entry's id. If only the receipt fails, the purchase is
// kept (saving again would book it twice) and the message says so.
// What is typed is kept on the server as a draft until everything is saved (purchaseDraft.ts, #518).
// BACKEND (B1 B): a partly entered lot (some cards held as "not yet entered" cost) has no endpoint yet.

import { uses } from "../../../lib/features";
import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { Overlay } from "../../../lib/Overlay";
import { ApiError } from "../../../lib/apiClient";
import { attachReceipt } from "../../../lib/receiptsApi";
import { useEscapeToClose } from "../../../lib/useEscape";
import "../inventory.css";
import { CardEntryList } from "../addCards/CardEntryList";
import { entryProblems, newEntry, purchaseCard, type CardEntry } from "../addCards/cardEntryLogic";
import { savePictures } from "../addCards/cardScanApi";
import { useLoad } from "../../bookkeeping/useLoad";
import { loadCard, type CardRow } from "../cards/cardsApi";
import { loadRequiredDetails } from "../saboSeller/saboSellerApi";
import { newClientId } from "../showMode/showModeLogic";
import { NameBox } from "../suggest/FormBoxes";
import { buildPurchaseRequest, newLotFor, postPurchase } from "./purchaseApi";
import {
  PARTNER_LABELS,
  PAYMENT_LABELS,
  PURCHASE_CHANNELS,
  purchaseChannels,
  buildPurchasePreview,
  countCards,
  formatCents,
  type PartnerName,
  type PaymentMethod,
  type PersonalPaymentChoice,
  type PurchaseChannel,
} from "./purchaseLogic";
import { serverTime } from "../../../lib/serverTime";
import { keptCard, resumedCards, usePurchaseDraft, type FoundDraft } from "./purchaseDraft";
import { PurchaseDraftOffer } from "./PurchaseDraftOffer";
import { resellProblems } from "./resellLogic";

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

/** The cards just saved, for Sabo's seller assistant. The purchase is already in the books, so a failure here is only
 * added to `warnings`: saving again would book it twice. */
async function loadNewCards(cards: { id: number }[], warnings: string[]): Promise<CardRow[]> {
  try {
    return (await Promise.all(cards.map((card) => loadCard(card.id)))) as unknown as CardRow[];
  } catch {
    warnings.push("The new cards did not open for eBay. Tick them in the inventory and choose Sell on eBay.");
    return [];
  }
}

export function NewPurchaseModal({ v }: ViewProps) {
  useEscapeToClose(v.closePurchase);
  const [clientId, setClientId] = useState(newClientId);
  const [purchaseType, setPurchaseType] = useState<PurchaseType>("cards");
  const [vendor, setVendor] = useState("");
  const [date, setDate] = useState(todayLocal);
  const [payment, setPayment] = useState<PaymentMethod>("bank");
  const [partner, setPartner] = useState<PartnerName>("lucas");
  const [personalChoice, setPersonalChoice] = useState<PersonalPaymentChoice>(null);
  const [channel, setChannel] = useState<PurchaseChannel>("none");
  const [entries, setEntries] = useState<CardEntry[]>(() => [newEntry()]);
  const [receiptCardTotal, setReceiptCardTotal] = useState("");
  const [shippingPaid, setShippingPaid] = useState("");
  const [salesTaxPaid, setSalesTaxPaid] = useState("");
  const [acceptsCertificate, setAcceptsCertificate] = useState(false);
  const [receipt, setReceipt] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  /** Files a resumed draft had: the receipt, and the ids of the cards with a picture. */
  const [lost, setLost] = useState<{ receipt: boolean; pictures: string[] }>({ receipt: false, pictures: [] });

  /** The boxes that are kept as they are. */
  const boxes = {
    purchaseType,
    date,
    payment,
    partner,
    personalChoice,
    channel,
    receiptCardTotal,
    shippingPaid,
    salesTaxPaid,
    acceptsCertificate,
  };
  const cardsToKeep = entries.map((entry) => keptCard(entry, lost.pictures));
  const draft = usePurchaseDraft(
    clientId,
    { ...boxes, vendor, cards: cardsToKeep, hadReceipt: Boolean(receipt) || lost.receipt },
    saving,
  );
  const resume = ({ client_id, content, was_saved }: FoundDraft) => {
    const saved = { ...boxes, ...content } as typeof boxes & typeof content;
    const cards = resumedCards(saved.cards);
    setClientId(client_id); // The same one, so a purchase that was saved after all isn't booked twice.
    setPurchaseType(saved.purchaseType);
    setVendor(saved.vendor);
    setDate(saved.date);
    setPayment(PAYMENT_ORDER.includes(saved.payment) ? saved.payment : "bank");
    setPartner(PARTNER_ORDER.includes(saved.partner) ? saved.partner : partner);
    setPersonalChoice(saved.personalChoice);
    setChannel(saved.channel in PURCHASE_CHANNELS ? saved.channel : "none");
    setEntries(cards.entries);
    setReceiptCardTotal(saved.receiptCardTotal);
    setShippingPaid(saved.shippingPaid);
    setSalesTaxPaid(saved.salesTaxPaid);
    setAcceptsCertificate(saved.acceptsCertificate);
    setLost({ receipt: saved.hadReceipt, pictures: cards.missing });
    draft.settle(was_saved);
  };
  const toPickAgain = entries.flatMap((entry, index) =>
    lost.pictures.includes(entry.id) && !entry.front ? [`the picture of card ${index + 1}`] : [],
  );
  if (lost.receipt && !receipt) toPickAgain.unshift("the receipt");

  const form = {
    cards: entries.map(purchaseCard),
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
  const unfinished = entries.filter((entry) => entryProblems(entry).length > 0).length;
  const reading = entries.some((entry) => entry.scan === "reading");
  const cannotSave = !preview.canSave || unfinished > 0 || reading || vendorMissing || saving;

  const requiredByEbay = useLoad(loadRequiredDetails).data?.required ?? [];
  const missingToResell = resellProblems(entries, requiredByEbay);

  const isBulk = purchaseType === "bulk_lot";
  const changeType = (type: PurchaseType) => {
    setPurchaseType(type);
    // Single cards have no group counts, so clear any typed while this was a bulk lot.
    if (type === "cards") setEntries(entries.map((entry) => ({ ...entry, count: "" })));
  };

  const save = async (thenResell: boolean) => {
    setSaving(true);
    setServerError(null);
    try {
      const lot = await newLotFor(vendor, countCards(form.cards));
      const response = await postPurchase(
        buildPurchaseRequest(
          { ...form, clientId, entryDate: date, reference: `Purchase from ${vendor.trim()}`, lot, channel },
          v.canPost,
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
      const warnings = [...response.warnings, ...(await savePictures(entries, response.cards))];
      if (receiptProblem)
        warnings.push(`The receipt did not save: ${receiptProblem} Press Add new inventory to send it again.`);
      else await draft.finish();
      // Saved the first time after all? Then the cards are in the lot from that time.
      const savedLot = response.cards[0]?.lot ?? lot;
      const resellCards = thenResell ? await loadNewCards(response.cards, warnings) : [];
      v.savePurchase(response.cards.length, formatCents(preview.totalPaidCents), warnings, savedLot, resellCards);
    } catch (error) {
      // Keep the screen open so nothing typed is lost. The server's own words say what to fix.
      setServerError(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
      setSaving(false);
    }
  };

  const { found } = draft;
  if (found) {
    return (
      <Overlay label="Buy cards">
        <div className="card purchase-card">
          <div className="purchase-head">
            <h2 className="h2">Buy cards</h2>
            <button className="btn2" onClick={v.closePurchase} aria-label="Close">
              ✕
            </button>
          </div>
          <PurchaseDraftOffer draft={found} resume={() => resume(found)} gone={() => draft.settle()} />
        </div>
      </Overlay>
    );
  }

  return (
    <Overlay label="Buy cards">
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
          <NameBox
            kind="vendor"
            label="Vendor *"
            value={vendor}
            onChange={setVendor}
            placeholder="Who we bought from"
          />
          <label>
            <span className="lbl">Date *</span>
            <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label>
            <span className="lbl">Bought through</span>
            <select className="in" value={channel} onChange={(e) => setChannel(e.target.value as PurchaseChannel)}>
              {purchaseChannels(channel).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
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

        <div className="lbl">
          {isBulk ? "Valuable cards one per row. Group cheap similar cards." : "Cards bought."} Boxes with a * are
          required.
        </div>
        <CardEntryList entries={entries} change={setEntries} many={isBulk} askCount={isBulk} />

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

        {toPickAgain.length ? (
          <div className="purchase-warning">
            Files are not kept with an unfinished purchase. Pick again: {toPickAgain.join(", ")}.
          </div>
        ) : null}
        {draft.problem ? (
          <div role="alert" className="purchase-error">
            What you typed is not kept yet. {draft.problem}
          </div>
        ) : draft.savedAt ? (
          <div className="lbl">
            Kept on the server at {serverTime(draft.savedAt).toLocaleTimeString()}. You can close this and go on later.
          </div>
        ) : null}

        <div className="purchase-actions">
          <button className="btn2" onClick={v.closePurchase}>
            Close
          </button>
          <button className="btn" disabled={cannotSave} onClick={() => save(false)}>
            {saving ? "Saving…" : "Save purchase"}
          </button>
          <button
            className="btn"
            hidden={!uses("ebay")}
            disabled={cannotSave || missingToResell.length > 0}
            onClick={() => save(true)}
            title="Saves the purchase, then opens the new cards ready to list on eBay"
          >
            Save and resell
          </button>
        </div>
        {uses("ebay") && missingToResell.length ? (
          <div className="lbl purchase-hint">
            To resell on eBay, still needed:
            {missingToResell.map((problem) => (
              <div key={problem}>{problem}</div>
            ))}
          </div>
        ) : null}
        {unfinished ? (
          <div className="lbl purchase-hint">
            {`${unfinished} card${unfinished === 1 ? "" : "s"} still ${unfinished === 1 ? "needs" : "need"} a required box.`}
          </div>
        ) : null}
        {reading ? <div className="lbl purchase-hint">Still reading a card.</div> : null}
        {vendorMissing ? <div className="lbl purchase-hint">Pick a vendor to save.</div> : null}
      </div>
    </Overlay>
  );
}
