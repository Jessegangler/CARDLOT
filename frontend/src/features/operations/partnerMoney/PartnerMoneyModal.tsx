// Partner money screen (flowchart page B6, section C): put money or things in, take money out (a draw), or pay a
// partner back. The rules live in partnerMoneyLogic.ts; the requests in partnerMoneyApi.ts.
// A partner's own cards are entered as on the purchase form, each with what it is worth.
// Contributions and pay-backs are saved as Drafts for Jesse. A draw is Jesse's only and the server posts it at once.

import { useState } from "react";
import type { ViewProps } from "../../../app/types";
import { ApiError } from "../../../lib/apiClient";
import { CardEntryList } from "../../inventory/addCards/CardEntryList";
import { entryProblems, newEntry, purchaseCard, type CardEntry } from "../../inventory/addCards/cardEntryLogic";
import { savePictures } from "../../inventory/addCards/cardScanApi";
import "../../inventory/inventory.css";
import {
  PARTNER_LABELS,
  formatCents,
  parseDollarsToCents,
  type PartnerName,
} from "../../inventory/purchase/purchaseLogic";
import { buildPartnerMoneyRequest, postCardContribution, postPartnerMoney } from "./partnerMoneyApi";
import {
  CONTRIBUTION_TYPES,
  KIND_LABELS,
  LONGEST_NOTE,
  buildPartnerMoneyPreview,
  cardsValue,
  type ContributionType,
  type PartnerMoneyKind,
} from "./partnerMoneyLogic";

const KINDS: PartnerMoneyKind[] = ["contribution", "draw", "pay_back"];
const PARTNER_ORDER: PartnerName[] = ["jesse", "lucas", "jaren"];

/** Today's date on this device, as YYYY-MM-DD. */
function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function PartnerMoneyModal({ v }: ViewProps) {
  const [kind, setKind] = useState<PartnerMoneyKind>("contribution");
  const [partner, setPartner] = useState<PartnerName>("lucas");
  const [contributionType, setContributionType] = useState<ContributionType>("cash");
  const [date, setDate] = useState(todayLocal);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [entries, setEntries] = useState<CardEntry[]>(() => [newEntry()]);
  const [paid, setPaid] = useState("");
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const isApprover = v.role === "approver";
  const withCards = kind === "contribution" && contributionType === "cards";
  const cards = entries.map(purchaseCard);
  const input = {
    kind,
    partner,
    contributionType,
    amount: withCards ? cardsValue(cards) : amount,
    note,
    isApprover,
  };
  const preview = buildPartnerMoneyPreview(input);
  const cardsUnfinished = entries.some((entry) => entryProblems(entry).length > 0 || entry.scan === "reading");
  const paidProblem = parseDollarsToCents(paid) === null;
  const canSave = preview.canSave && !(withCards && (cardsUnfinished || paidProblem));
  const postsNow = kind === "draw" || (withCards && isApprover);

  const save = async () => {
    setSaving(true);
    setServerError(null);
    try {
      const total = formatCents(preview.amountCents);
      if (withCards) {
        const saved = await postCardContribution({ partner, cards, note, paid, entryDate: date }, isApprover);
        const problems = await savePictures(entries, saved.cards);
        const count = `${saved.cards.length} card${saved.cards.length === 1 ? "" : "s"} put in`;
        v.savePartnerMoney(count, PARTNER_LABELS[partner], total, postsNow, problems.join(" "));
        return;
      }
      await postPartnerMoney(buildPartnerMoneyRequest(input, date));
      v.savePartnerMoney(KIND_LABELS[kind], PARTNER_LABELS[partner], total, postsNow);
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
      setSaving(false);
    }
  };

  return (
    <div className="purchase-overlay">
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">Partner money</h2>
          <button className="btn2" onClick={v.closePartnerMoney} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="show-cash-steps" role="tablist">
          {KINDS.map((each) => (
            <button
              key={each}
              role="tab"
              aria-selected={kind === each}
              className={kind === each ? "btn2 show-cash-step on" : "btn2 show-cash-step"}
              onClick={() => {
                setKind(each);
                // The note means something different on each tab, so start it fresh.
                setNote("");
                setServerError(null);
              }}
            >
              {KIND_LABELS[each]}
            </button>
          ))}
        </div>

        <div className="purchase-grid">
          <label>
            <span className="lbl">Partner *</span>
            <select className="in" value={partner} onChange={(e) => setPartner(e.target.value as PartnerName)}>
              {PARTNER_ORDER.map((name) => (
                <option key={name} value={name}>
                  {PARTNER_LABELS[name]}
                </option>
              ))}
            </select>
          </label>
          {kind === "contribution" ? (
            <label>
              <span className="lbl">What they put in *</span>
              <select
                className="in"
                value={contributionType}
                onChange={(e) => setContributionType(e.target.value as ContributionType)}
              >
                {CONTRIBUTION_TYPES.map((each) => (
                  <option key={each.value} value={each.value}>
                    {each.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label>
            <span className="lbl">Date *</span>
            <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          {withCards ? (
            <label>
              <span className="lbl">What {PARTNER_LABELS[partner]} paid for all of them</span>
              <input
                className="in"
                value={paid}
                onChange={(e) => setPaid(e.target.value)}
                placeholder="Leave empty if not known"
                inputMode="decimal"
              />
            </label>
          ) : (
            <label>
              <span className="lbl">{kind === "contribution" ? "Value *" : "Amount *"}</span>
              <input
                className="in"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="$0.00"
                inputMode="decimal"
              />
            </label>
          )}
          {kind !== "pay_back" ? (
            <label>
              <span className="lbl">{kind === "contribution" ? "How the value was set *" : "Agreement *"}</span>
              <input
                className="in"
                value={note}
                maxLength={LONGEST_NOTE}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  withCards
                    ? "eBay sold prices that day"
                    : kind === "contribution"
                      ? "Receipt, or what it sells for"
                      : "All three partners agreed"
                }
              />
            </label>
          ) : null}
        </div>

        {withCards ? (
          <>
            <div className="lbl">
              Enter what each card is worth that day. It becomes the card's cost and {PARTNER_LABELS[partner]}'s
              capital. What they paid is only kept for the tax preparer.
            </div>
            <CardEntryList entries={entries} change={setEntries} many askCount priceLabel="Worth that day" />
          </>
        ) : null}
        {withCards && paidProblem ? (
          <div role="alert" className="purchase-error">
            What they paid is not a dollar amount.
          </div>
        ) : null}

        <div className="lbl">What the app will post</div>
        <table className="purchase-lines">
          <tbody>
            {preview.lines.map((line) => (
              <tr key={line.account}>
                <td>
                  {line.creditCents > 0 ? "Credit" : "Debit"} {line.account}
                </td>
                <td className="amount">{formatCents(line.creditCents > 0 ? line.creditCents : line.debitCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {kind === "draw" ? <div className="lbl">A draw is posted straight away, not saved as a draft.</div> : null}

        {preview.problems.map((problem) => (
          <div key={problem} role="alert" className="purchase-error">
            {problem}
          </div>
        ))}
        {serverError ? (
          <div role="alert" className="purchase-error">
            {serverError}
          </div>
        ) : null}

        <div className="purchase-actions">
          <button className="btn2" onClick={v.closePartnerMoney}>
            Cancel
          </button>
          <button className="btn" disabled={!canSave || saving} onClick={save}>
            {saving ? "Saving…" : kind === "draw" ? "Post draw" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
