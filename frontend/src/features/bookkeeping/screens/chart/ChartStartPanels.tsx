/**
 * The two panels that help set the chart up: the empty-chart start (import from Xero, the recommended chart, or
 * add accounts by hand) and the warning when the chart lacks accounts the posting rules book to.
 */

import { booksApi } from "../../api";
import { ErrorNote } from "../../ui";
import { useAction } from "../../useLoad";

export function EmptyChartPanel({
  isApprover,
  onImport,
  onAddAccount,
  onFilled,
}: {
  isApprover: boolean;
  onImport: () => void;
  onAddAccount: () => void;
  onFilled: () => void;
}) {
  const fill = useAction();
  return (
    <div className="bkEmptyChart">
      <h2>Your chart of accounts is empty</h2>
      {isApprover ? (
        <>
          <p className="bkMuted">
            Bring yours over from Xero (Accounting › Chart of accounts › Export), start from the recommended chart and
            change it as you go, or add accounts one by one.
          </p>
          <div className="bkRow" style={{ justifyContent: "center" }}>
            <button className="btn" onClick={onImport}>
              Import your chart from Xero
            </button>
            <button
              className="btn2"
              disabled={fill.busy}
              onClick={() => fill.run(() => booksApi.addRecommendedAccounts(false), onFilled)}
            >
              Use the recommended chart
            </button>
            <button className="btn2" onClick={onAddAccount}>
              Add an account
            </button>
          </div>
          <ErrorNote text={fill.error} />
        </>
      ) : (
        <p className="bkMuted">The approver sets up the chart of accounts.</p>
      )}
    </div>
  );
}

export function MissingAccountsWarning({
  missing,
  isApprover,
  onMatch,
  onAdded,
}: {
  missing: string[];
  isApprover: boolean;
  /** The chart may have them under another code or name. */
  onMatch: () => void;
  onAdded: () => void;
}) {
  const add = useAction();
  if (!missing.length) return null;
  return (
    <div className="acctWarn" role="alert">
      The app books to {missing.length === 1 ? "an account" : "accounts"} your chart doesn't have:{" "}
      <b>{missing.join(", ")}</b>. Until {missing.length === 1 ? "it is" : "they are"} added, anything that books there
      is refused.{" "}
      {isApprover ? (
        <>
          <button
            className="acctLink"
            disabled={add.busy}
            onClick={() => add.run(() => booksApi.addRecommendedAccounts(true), onAdded)}
          >
            Add {missing.length === 1 ? "it" : "them"} now
          </button>{" "}
          or{" "}
          <button className="acctLink" disabled={add.busy} onClick={onMatch}>
            pick accounts you already have
          </button>
        </>
      ) : null}
      <ErrorNote text={add.error} />
    </div>
  );
}
