/**
 * One statement line on Reconcile, laid out like Xero's: the bank's line on the left (date, description, Spent
 * and Received), the OK button in the middle, and on the right what it is in the books, under four tabs:
 *
 * - Match: confirm entries already booked (the app's suggestion is ticked; Find & Match lists the rest). On an
 *   eBay deposit, Sabo takes the payout CSV and books and matches it in one go.
 * - Create: code the line to an account, with who it was and why, or split it into parts.
 * - Transfer: money moved to or from another of the business's money accounts.
 * - Discuss: a note on the line, kept until it is reconciled.
 *
 * OK does what the open tab says. Only the approver reconciles; anyone who can write keeps notes.
 */

import { useId, useState } from "react";
import { booksApi, type Account, type Contact, type FeedLine } from "../../api";
import { accountLabel, money, shortDate } from "../../format";
import { AccountSelect, ErrorNote } from "../../ui";
import { useAction, useLoad } from "../../useLoad";
import {
  looksLikePayout,
  matchShortfall,
  openingTab,
  spentAndReceived,
  tabsFor,
  waitsForShow,
  type LineTab,
} from "./reconcileView";
import { SaboPayoutDrop } from "./SaboPayoutDrop";
import { SplitForm } from "./SplitForm";

interface StatementLineRowProps {
  line: FeedLine;
  /** Every account, for Create. */
  accounts: Account[];
  /** The other money accounts, for Transfer. */
  otherBanks: Account[];
  contacts: Contact[];
  isApprover: boolean;
  onReconciled: () => void;
  /** Opens a payout in Payouts, for one Sabo could not book on its own. */
  onOpenPayout: (payoutId: number) => void;
}

interface CreateDraft {
  who: string;
  accountId: number | "";
  why: string;
  rulePattern: string;
  /** It pays for the renewed paper that was suggested. */
  paysForPaper: boolean;
}

/** Where a draft for the same amount gets posted. */
const DRAFT_SCREENS: Record<string, { path: string; name: string } | undefined> = {
  draft: { path: "journals", name: "Manual journals" },
  payout_draft: { path: "payouts", name: "Payouts" },
};

export function StatementLineRow({
  line,
  accounts,
  otherBanks,
  contacts,
  isApprover,
  onReconciled,
  onOpenPayout,
}: StatementLineRowProps) {
  const isTransfer = line.suggestion?.kind === "transfer";
  const paper = line.suggestion?.document_id ?? null;
  const draftScreen = DRAFT_SCREENS[line.suggestion?.kind ?? ""];
  const [tab, setTab] = useState<LineTab>(openingTab(line));
  const [picked, setPicked] = useState<number[]>(line.suggestion?.entry_ids ?? []);
  const [create, setCreate] = useState<CreateDraft>({
    who: "",
    accountId: isTransfer ? "" : (line.suggestion?.account_id ?? ""),
    why: paper === null ? line.description : (line.suggestion?.label ?? line.description),
    rulePattern: "",
    paysForPaper: paper !== null,
  });
  const [splitting, setSplitting] = useState(false);
  const [transfer, setTransfer] = useState<{ accountId: number | ""; reference: string }>({
    accountId: isTransfer ? (line.suggestion?.account_id ?? "") : "",
    reference: "",
  });
  const candidates = useLoad(
    () => (tab === "match" ? booksApi.feedLineCandidates(line.id) : Promise.resolve([])),
    `${line.id}|${tab}`,
  );
  const ok = useAction();
  const { spent, received } = spentAndReceived(line.amount_cents);
  const shortfall = matchShortfall(line, candidates.data ?? [], picked);

  const ready =
    isApprover &&
    ((tab === "match" && picked.length > 0 && shortfall === 0) ||
      (tab === "create" && !splitting && create.accountId !== "" && create.why.trim() !== "") ||
      (tab === "transfer" && transfer.accountId !== ""));

  async function contactIdFor(name: string): Promise<number | null> {
    const typed = name.trim();
    if (!typed) return null;
    const known = contacts.find((contact) => contact.name.toLowerCase() === typed.toLowerCase());
    return known ? known.id : (await booksApi.createContact(typed)).id;
  }

  function confirm() {
    if (tab === "match") {
      ok.run(() => booksApi.matchFeedLine(line.id, picked), onReconciled);
    } else if (tab === "create" && create.accountId !== "") {
      const accountId = create.accountId;
      ok.run(async () => {
        await booksApi.createFromFeedLine(line.id, {
          account_id: accountId,
          description: create.why.trim(),
          save_rule_pattern: create.rulePattern.trim(),
          contact_id: await contactIdFor(create.who),
          ...(paper !== null && create.paysForPaper ? { document_id: paper } : {}),
        });
      }, onReconciled);
    } else if (tab === "transfer" && transfer.accountId !== "") {
      const other = otherBanks.find((bank) => bank.id === transfer.accountId);
      const direction = line.amount_cents < 0 ? "to" : "from";
      ok.run(
        () =>
          booksApi.createFromFeedLine(line.id, {
            account_id: Number(transfer.accountId),
            description: transfer.reference.trim() || `Transfer ${direction} ${other?.name ?? "another account"}`,
          }),
        onReconciled,
      );
    }
  }

  return (
    <div className="recLine">
      <div className="recStatement">
        <div className="recStatementText">
          <div className="bkMuted">{shortDate(line.line_date)}</div>
          <div className="recDescription">{line.description}</div>
          {line.flag ? <div className="recNoteFlag">Check first: {line.flag}</div> : null}
          {line.note ? <div className="recNoteFlag">Note: {line.note}</div> : null}
        </div>
        <div className="recMoney">
          <span className="bkMuted">Spent</span>
          <b className="num">{spent === null ? "" : money(spent)}</b>
        </div>
        <div className="recMoney">
          <span className="bkMuted">Received</span>
          <b className="num">{received === null ? "" : money(received)}</b>
        </div>
      </div>

      <div className="recOk">
        <button
          className="btn"
          disabled={!ready || ok.busy}
          title={isApprover ? undefined : "Only the approver reconciles."}
          onClick={confirm}
        >
          OK
        </button>
      </div>

      <div className="recPanel">
        <div className="recPanelTabs" role="tablist" aria-label="What this line is">
          {tabsFor(line).map((item) => (
            <button
              key={item.key}
              role="tab"
              aria-selected={item.key === tab}
              className={item.key === tab ? "recPanelTab recPanelTabOn" : "recPanelTab"}
              onClick={() => setTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="recPanelBody">
          {tab === "match" && isApprover && looksLikePayout(line) ? (
            <SaboPayoutDrop line={line} onReconciled={onReconciled} onOpenPayout={onOpenPayout} />
          ) : null}
          {tab === "match" && waitsForShow(line) ? (
            <p>
              This looks like a payment at {line.suggestion?.label}, which isn't in the books yet.{" "}
              <a href={`#/events/shows/${line.suggestion?.show_id}`}>Wrap up that event</a> first, then match this line.
            </p>
          ) : null}
          {tab === "match" && !waitsForShow(line) ? (
            <MatchPanel
              line={line}
              candidates={candidates.data ?? []}
              loading={candidates.loading}
              picked={picked}
              shortfall={shortfall}
              onPick={setPicked}
            />
          ) : null}
          {draftScreen && tab !== "discuss" ? (
            <p className="acctWarn">
              &ldquo;{line.suggestion?.label}&rdquo; is waiting as a draft for the same amount.{" "}
              <a href={`#/bookkeeping/${draftScreen.path}`}>Post it in {draftScreen.name}</a> first, then match this
              line. Booking the line here too would count it twice.
            </p>
          ) : null}
          {tab === "create" && !splitting ? (
            <CreatePanel
              accounts={accounts.filter((account) => account.id !== line.account_id)}
              contacts={contacts}
              draft={create}
              paper={paper === null ? "" : (line.suggestion?.label ?? "")}
              onChange={(patch) => setCreate({ ...create, ...patch })}
              onSplit={() => setSplitting(true)}
            />
          ) : null}
          {tab === "create" && splitting ? (
            <>
              <SplitForm
                line={line}
                accounts={accounts.filter((account) => account.id !== line.account_id)}
                onDone={onReconciled}
              />
              <button className="acctLink" onClick={() => setSplitting(false)}>
                Back to one account
              </button>
            </>
          ) : null}
          {tab === "transfer" ? (
            <TransferPanel
              banks={otherBanks}
              draft={transfer}
              onChange={(patch) => setTransfer({ ...transfer, ...patch })}
            />
          ) : null}
          {tab === "discuss" ? <DiscussPanel line={line} onSaved={onReconciled} /> : null}
        </div>
        <ErrorNote text={ok.error || candidates.error} />
      </div>
    </div>
  );
}

function MatchPanel({
  line,
  candidates,
  loading,
  picked,
  shortfall,
  onPick,
}: {
  line: FeedLine;
  candidates: { entry_id: number; entry_date: string; reference: string; amount_cents: number }[];
  loading: boolean;
  picked: number[];
  shortfall: number;
  onPick: (ids: number[]) => void;
}) {
  if (loading) return <p className="bkMuted">Finding entries…</p>;
  if (candidates.length === 0) {
    return <p className="bkMuted">Nothing booked to match. Use Create, Transfer or Discuss.</p>;
  }
  const toggle = (id: number) => onPick(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id]);
  return (
    <>
      <div className="recPanelHint">
        {line.suggestion?.entry_ids.length ? `Suggested: ${line.suggestion.label}. ` : ""}
        Tick the entries this line pays for.
      </div>
      <div className="recCandidates">
        {candidates.map((candidate) => (
          <label key={candidate.entry_id} className="recCandidate">
            <input
              type="checkbox"
              checked={picked.includes(candidate.entry_id)}
              onChange={() => toggle(candidate.entry_id)}
            />
            <span className="bkMuted">{shortDate(candidate.entry_date)}</span>
            <span className="recCandidateRef">{candidate.reference}</span>
            <b className="num">{money(candidate.amount_cents)}</b>
          </label>
        ))}
      </div>
      {picked.length > 0 && shortfall !== 0 ? (
        <div className="bkMuted">
          {money(Math.abs(shortfall))} {shortfall > 0 === line.amount_cents > 0 ? "still to match" : "too much"}
        </div>
      ) : null}
    </>
  );
}

function CreatePanel({
  accounts,
  contacts,
  draft,
  paper,
  onChange,
  onSplit,
}: {
  accounts: Account[];
  contacts: Contact[];
  draft: CreateDraft;
  /** The renewed paper it looks like, or "". */
  paper: string;
  onChange: (patch: Partial<CreateDraft>) => void;
  onSplit: () => void;
}) {
  const listId = useId();
  return (
    <div className="recCreate">
      {paper ? (
        <label className="recPanelHint">
          <input
            type="checkbox"
            checked={draft.paysForPaper}
            onChange={(e) => onChange({ paysForPaper: e.target.checked })}
          />{" "}
          This paid for {paper}. The paper goes with it as the receipt.
        </label>
      ) : null}
      <label className="recField">
        <span>Who</span>
        <input
          className="in"
          list={listId}
          placeholder="Name of the contact"
          value={draft.who}
          onChange={(e) => onChange({ who: e.target.value })}
        />
        <datalist id={listId}>
          {contacts.map((contact) => (
            <option key={contact.id} value={contact.name} />
          ))}
        </datalist>
      </label>
      <label className="recField">
        <span>What</span>
        <AccountSelect accounts={accounts} value={draft.accountId} onChange={(accountId) => onChange({ accountId })} />
      </label>
      <label className="recField recFieldWide">
        <span>Why</span>
        <input className="in" value={draft.why} onChange={(e) => onChange({ why: e.target.value })} />
      </label>
      <label className="recField recFieldWide">
        <span>Remember</span>
        <input
          className="in"
          placeholder="Text to code like this next time (optional)"
          value={draft.rulePattern}
          onChange={(e) => onChange({ rulePattern: e.target.value })}
        />
      </label>
      <button className="acctLink" onClick={onSplit}>
        Split into parts
      </button>
    </div>
  );
}

function TransferPanel({
  banks,
  draft,
  onChange,
}: {
  banks: Account[];
  draft: { accountId: number | ""; reference: string };
  onChange: (patch: Partial<{ accountId: number | ""; reference: string }>) => void;
}) {
  const group = useId();
  if (banks.length === 0) return <p className="bkMuted">There is no other money account to transfer to.</p>;
  return (
    <div className="recCreate">
      <fieldset className="recField recBankChoice">
        <legend>Select a bank account</legend>
        {banks.map((bank) => (
          <label key={bank.id}>
            <input
              type="radio"
              name={group}
              checked={draft.accountId === bank.id}
              onChange={() => onChange({ accountId: bank.id })}
            />
            {accountLabel(bank)}
          </label>
        ))}
      </fieldset>
      <label className="recField">
        <span>Reference</span>
        <input className="in" value={draft.reference} onChange={(e) => onChange({ reference: e.target.value })} />
      </label>
    </div>
  );
}

function DiscussPanel({ line, onSaved }: { line: FeedLine; onSaved: () => void }) {
  const [note, setNote] = useState(line.note);
  const save = useAction();
  return (
    <div className="recCreate">
      <label className="recField recFieldWide">
        <span>Note</span>
        <textarea
          className="in"
          rows={3}
          placeholder="A question or reminder about this line"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <div>
        <button
          className="bkSmallButton"
          disabled={save.busy || note.trim() === line.note}
          onClick={() => save.run(() => booksApi.setFeedLineNote(line.id, note), onSaved)}
        >
          Save note
        </button>
      </div>
      <ErrorNote text={save.error} />
    </div>
  );
}
