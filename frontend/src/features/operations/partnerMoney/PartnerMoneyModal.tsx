// Partner money screen (flowchart page B6, section C): put money or things in, take money out (a draw), or pay a
// partner back. The rules live in partnerMoneyLogic.ts; the requests in partnerMoneyApi.ts.
// A partner's own cards are entered as on the purchase form, each at what the partner paid for it.
// Cash can come from several partners in one save (TogetherForm), and what was put in can be changed or undone
// (PutInList). What Jesse puts in is posted at once; pay-backs, and all the others save, are Drafts for Jesse.
// A draw is Jesse's only, and the server posts it at once.

import { useState } from "react";
import { OwnerSelect } from "../../inventory/purchase/WhichOwner";
import { capital, firstPick, ownerName, OwnerWord } from "../../../lib/owners";
import { filesAsCorporation } from "../../../lib/filesTaxes";
import type { ViewProps } from "../../../app/types";
import { Overlay } from "../../../lib/Overlay";
import { ApiError } from "../../../lib/apiClient";
import { useEscapeToClose } from "../../../lib/useEscape";
import { CardEntryList } from "../../inventory/addCards/CardEntryList";
import { entryProblems, newEntry, purchaseCard, type CardEntry } from "../../inventory/addCards/cardEntryLogic";
import { savePictures } from "../../inventory/addCards/cardScanApi";
import "../../inventory/inventory.css";
import { formatCents } from "../../inventory/purchase/purchaseLogic";
import { buildPartnerMoneyRequest, postCardContribution, postPartnerMoney } from "./partnerMoneyApi";
import {
  CONTRIBUTION_TYPES,
  KIND_LABELS,
  LONGEST_NOTE,
  agreedWords,
  buildPartnerMoneyPreview,
  cardsValue,
  isCash,
  type ContributionType,
  type PartnerMoneyKind,
} from "./partnerMoneyLogic";
import { PutInList } from "./PutInList";
import { TogetherForm } from "./TogetherForm";

const KINDS: PartnerMoneyKind[] = ["contribution", "draw", "pay_back"];

/** Today's date on this device, as YYYY-MM-DD. */
function todayLocal(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function PartnerMoneyModal({ v }: ViewProps) {
  useEscapeToClose(v.closePartnerMoney);
  const [kind, setKind] = useState<PartnerMoneyKind>("contribution");
  const [partner, setPartner] = useState(firstPick);
  const [contributionType, setContributionType] = useState<ContributionType>("cash");
  const [date, setDate] = useState(todayLocal);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [entries, setEntries] = useState<CardEntry[]>(() => [newEntry()]);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const isApprover = v.canPost;
  const withCards = kind === "contribution" && contributionType === "cards";
  const cards = entries.map(purchaseCard);
  const input = {
    kind,
    partner,
    contributionType,
    amount: withCards ? cardsValue(cards) : amount,
    cards: withCards ? cards : [],
    note,
    isApprover,
  };
  const preview = buildPartnerMoneyPreview(input);
  const cardsUnfinished = entries.some((entry) => entryProblems(entry).length > 0 || entry.scan === "reading");
  const canSave = preview.canSave && !(withCards && cardsUnfinished);
  const postsNow = kind === "draw" || (kind === "contribution" && isApprover);
  const together = kind === "contribution" && isCash(contributionType);

  const save = async () => {
    setSaving(true);
    setServerError(null);
    try {
      const total = formatCents(preview.amountCents);
      if (withCards) {
        const saved = await postCardContribution({ partner, cards, note, entryDate: date }, isApprover);
        const problems = await savePictures(entries, saved.cards);
        const count = `${saved.cards.length} card${saved.cards.length === 1 ? "" : "s"} put in`;
        v.savePartnerMoney(count, ownerName(partner), total, postsNow, problems.join(" "));
        return;
      }
      await postPartnerMoney(buildPartnerMoneyRequest(input, date));
      v.savePartnerMoney(KIND_LABELS[kind], ownerName(partner), total, postsNow);
    } catch (error) {
      setServerError(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
      setSaving(false);
    }
  };

  return (
    <Overlay label={`${OwnerWord()} money`}>
      <div className="card purchase-card">
        <div className="purchase-head">
          <h2 className="h2">{OwnerWord()} money</h2>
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
          {together ? null : (
            <label>
              <span className="lbl">{OwnerWord()} *</span>
              <OwnerSelect value={partner} onChange={setPartner} />
            </label>
          )}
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
          {withCards || together ? null : (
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
          {kind !== "pay_back" && !together ? (
            <label>
              <span className="lbl">
                {withCards
                  ? "How they know the price *"
                  : kind === "contribution"
                    ? "How the value was set *"
                    : "Agreement *"}
              </span>
              <input
                className="in"
                value={note}
                maxLength={LONGEST_NOTE}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  withCards
                    ? "Receipt, eBay order, or from memory"
                    : kind === "contribution"
                      ? "Receipt, or what it sells for"
                      : capital(agreedWords())
                }
              />
            </label>
          ) : null}
        </div>

        {withCards ? (
          <>
            <div className="lbl">
              Enter what {ownerName(partner)} paid for each card, not what it is worth now. That becomes the card's cost
              and {ownerName(partner)}'s capital.
            </div>
            <CardEntryList entries={entries} change={setEntries} many askCount priceLabel="Price they paid" />
          </>
        ) : null}

        {together ? (
          <TogetherForm
            contributionType={contributionType}
            date={date}
            postNow={isApprover}
            onSaved={(who, total) => v.savePartnerMoney("Cash put in", who, total, isApprover)}
            onClose={v.closePartnerMoney}
          />
        ) : (
          <>
            <div className="lbl">What the app will post</div>
            <table className="purchase-lines">
              <tbody>
                {preview.lines.map((line, at) => (
                  <tr key={at}>
                    <td>
                      {line.creditCents > 0 ? "Credit" : "Debit"} {line.account}
                    </td>
                    <td className="amount">{formatCents(line.creditCents > 0 ? line.creditCents : line.debitCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {kind === "draw" ? <div className="lbl">A draw is posted straight away, not saved as a draft.</div> : null}
            {kind === "draw" && filesAsCorporation() ? (
              <div className="lbl">
                The business files as a corporation, so this isn't pay: pay for work goes through payroll. Ask your
                accountant what to call this money.
              </div>
            ) : null}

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
          </>
        )}
        {kind === "contribution" ? <PutInList isApprover={isApprover} /> : null}
      </div>
    </Overlay>
  );
}
