// The forms about a paper's expiration date (#234): the fields, changing them on a document, and Renew.

import { useState } from "react";
import { ACCEPTED_FILES, type CompanyDocument, type Expiry } from "./documentsApi";
import { costOf, costText, draftOf, expiryOf, type ExpiryDraft } from "./expiry";

const NOT_IN_THE_BOOKS = "The cost is only kept with the paper. CARDLOT doesn't put it in the books.";

export function ExpiryFields({ draft, change }: { draft: ExpiryDraft; change: (draft: ExpiryDraft) => void }) {
  const set = (typed: Partial<ExpiryDraft>) => change({ ...draft, ...typed });
  return (
    <>
      <label>
        <span className="lbl">Expiration date</span>
        <input className="in" type="date" value={draft.day} onChange={(event) => set({ day: event.target.value })} />
      </label>
      <label>
        <span className="lbl">How often it renews</span>
        <select
          className="in"
          value={draft.renews}
          onChange={(event) => set({ renews: event.target.value as ExpiryDraft["renews"] })}
        >
          <option value="">Pick one</option>
          <option value="years">Every … years</option>
          <option value="months">Every … months</option>
          <option value="never">It doesn't renew</option>
        </select>
      </label>
      {draft.renews === "years" || draft.renews === "months" ? (
        <label>
          <span className="lbl">How many {draft.renews}</span>
          <input
            className="in"
            type="number"
            min="1"
            value={draft.every}
            onChange={(event) => set({ every: event.target.value })}
          />
        </label>
      ) : null}
      <label>
        <span className="lbl">What renewing costs ($0 is fine)</span>
        <input
          className="in"
          inputMode="decimal"
          value={draft.cost}
          onChange={(event) => set({ cost: event.target.value })}
        />
      </label>
      <label>
        <span className="lbl">Where to renew it (web address)</span>
        <input
          className="in"
          type="url"
          placeholder="https://"
          value={draft.renewAt}
          onChange={(event) => set({ renewAt: event.target.value })}
        />
      </label>
      <small>{NOT_IN_THE_BOOKS}</small>
    </>
  );
}

interface FormProps {
  document: CompanyDocument;
  busy: boolean;
  close: () => void;
}

export function ChangeExpiry({ document, busy, close, save }: FormProps & { save: (expiry: Expiry | null) => void }) {
  const [draft, setDraft] = useState(draftOf(document));
  const expiry = expiryOf(draft);
  return (
    <form
      className="papers-upload"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (expiry) save(expiry);
      }}
    >
      <ExpiryFields draft={draft} change={setDraft} />
      <div className="papers-actions">
        <button className="btn" disabled={busy || !expiry}>
          Save
        </button>
        {document.expires_on ? (
          <button type="button" className="btn2" disabled={busy} onClick={() => save(null)}>
            Remove the date
          </button>
        ) : null}
        <button type="button" className="btn2" disabled={busy} onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}

interface RenewProps extends FormProps {
  renew: (file: File, expiresOn: string, costCents: number) => void;
}

/** The new date and the cost start from how often it renews and from last time. */
export function RenewForm({ document, busy, close, renew }: RenewProps) {
  const [file, setFile] = useState<File | null>(null);
  const [day, setDay] = useState(document.next_expires_on ?? "");
  const [cost, setCost] = useState(costText(document.renewal_cost_cents));
  const cents = costOf(cost);
  return (
    <form
      className="papers-upload"
      onSubmit={(event) => {
        event.preventDefault();
        if (file && day && cents !== null) renew(file, day, cents);
      }}
    >
      <label>
        <span className="lbl">The new paper</span>
        <input
          className="in"
          type="file"
          accept={ACCEPTED_FILES}
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </label>
      <label>
        <span className="lbl">New expiration date</span>
        <input className="in" type="date" value={day} onChange={(event) => setDay(event.target.value)} />
      </label>
      <label>
        <span className="lbl">What it cost this time ($0 is fine)</span>
        <input className="in" inputMode="decimal" value={cost} onChange={(event) => setCost(event.target.value)} />
      </label>
      <small>{NOT_IN_THE_BOOKS}</small>
      <div className="papers-actions">
        <button className="btn" disabled={busy || !file || !day || cents === null}>
          Save the renewal
        </button>
        <button type="button" className="btn2" disabled={busy} onClick={close}>
          Cancel
        </button>
      </div>
    </form>
  );
}
