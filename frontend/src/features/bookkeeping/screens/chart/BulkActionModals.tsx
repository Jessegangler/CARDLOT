/** The two bulk actions that ask first: Change tax rate (pick the rate) and Delete (confirm, it can't be undone). */

import { useState } from "react";
import { booksApi, type Account } from "../../api";
import { accountLabel } from "../../format";
import { ErrorNote, Field, Modal } from "../../ui";
import { useAction } from "../../useLoad";

export function ChangeTaxRateModal({
  accounts,
  taxRates,
  onClose,
  onDone,
}: {
  accounts: Account[];
  taxRates: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [rate, setRate] = useState(taxRates[0] ?? "");
  const save = useAction();
  const ids = accounts.map((account) => account.id);
  return (
    <Modal
      title="Change tax rate"
      onClose={onClose}
      footer={
        <>
          <button className="btn2" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn"
            disabled={save.busy || !rate}
            onClick={() => save.run(() => booksApi.setTaxRate(ids, rate), onDone)}
          >
            Save
          </button>
        </>
      }
    >
      <p>
        New tax rate for the {accounts.length} selected {accounts.length === 1 ? "account" : "accounts"}:
      </p>
      <Field label="Tax rate">
        <select className="in" value={rate} onChange={(e) => setRate(e.target.value)}>
          {taxRates.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </Field>
      <ErrorNote text={save.error} />
    </Modal>
  );
}

export function DeleteAccountsModal({
  accounts,
  onClose,
  onDone,
}: {
  accounts: Account[];
  onClose: () => void;
  onDone: () => void;
}) {
  const remove = useAction();
  const blocked = accounts.filter((account) => !account.can_delete);
  const ids = accounts.map((account) => account.id);
  return (
    <Modal
      title="Delete accounts"
      onClose={onClose}
      footer={
        <>
          <button className="btn2" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn bkDanger"
            disabled={remove.busy || blocked.length > 0}
            onClick={() => remove.run(() => booksApi.deleteAccounts(ids), onDone)}
          >
            Delete
          </button>
        </>
      }
    >
      {blocked.length ? (
        <div className="acctWarn">
          These have entries, or CARDLOT books to them by itself, so they can&apos;t be deleted. Untick them to delete
          the rest: {blocked.map(accountLabel).join(", ")}.
        </div>
      ) : (
        <p>
          Delete {accounts.map(accountLabel).join(", ")}? This can't be undone. Nothing has been booked to{" "}
          {accounts.length === 1 ? "it" : "them"}.
        </p>
      )}
      <ErrorNote text={remove.error} />
    </Modal>
  );
}
