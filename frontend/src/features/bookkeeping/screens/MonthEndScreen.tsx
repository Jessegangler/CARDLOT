/** Month end (B8 A): the app runs the close checks; Jesse locks the month when every blocking check passes. */

import { monthsIntoYear } from "../../../lib/businessYear";
import { useState } from "react";
import { booksApi } from "../api";
import { lastMonthKey } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";

export function MonthEndScreen({ isApprover, go }: ScreenProps) {
  const [month, setMonth] = useState(lastMonthKey());
  const checks = useLoad(() => booksApi.closeChecks(month), month);
  const action = useAction();
  const [reason, setReason] = useState("");
  const [result, setResult] = useState("");
  const readyToLock = (checks.data ?? []).every((check) => check.ok || !check.blocking);

  return (
    <div className="bkGrid">
      <Card title="Close checks" flow="B8 A">
        <div className="bkRow" style={{ margin: "8px 0" }}>
          <input
            className="in"
            type="month"
            aria-label="Month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              setResult("");
            }}
            style={{ width: "auto" }}
          />
          <button className="acctLink" onClick={checks.reload}>
            Run the checks again
          </button>
        </div>
        <LoadState loading={checks.loading} error={checks.error} empty={!checks.data}>
          <table className="bkTable">
            <tbody>
              {(checks.data ?? []).map((check) => (
                <tr key={check.key}>
                  <td className={check.ok ? "bkOk" : check.blocking ? "bkBad" : "bkMuted"}>
                    {check.ok ? "✓" : check.blocking ? "✗" : "!"}
                  </td>
                  <td className="bkCheckText">
                    {check.label}
                    {check.blocking ? null : <span className="bkMuted"> (does not block the lock)</span>}
                    {check.detail ? <div className="bkMuted">{check.detail}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </LoadState>
      </Card>
      <Card title="Lock the month" flow="B8 A">
        {isApprover ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "8px" }}>
            <button
              className="btn"
              disabled={action.busy || !readyToLock}
              onClick={() =>
                action.run(async () => {
                  await booksApi.lockMonth(month);
                  setResult(`${month} is locked. Nothing dated in it can change.`);
                }, checks.reload)
              }
            >
              Lock {month}
            </button>
            {!readyToLock ? <span className="bkMuted">Every check marked ✗ must pass first.</span> : null}
            <div className="bkRow">
              <input
                className="in"
                aria-label="Reason to unlock"
                placeholder="Reason to unlock (kept in the history)"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                style={{ width: "260px" }}
              />
              <button
                className="btn2"
                disabled={action.busy || !reason.trim()}
                onClick={() =>
                  action.run(async () => {
                    await booksApi.unlockMonth(month, reason.trim());
                    setReason("");
                    setResult(`${month} is open again.`);
                  }, checks.reload)
                }
              >
                Unlock
              </button>
            </div>
          </div>
        ) : (
          <div className="bkMuted">The approver locks and unlocks months.</div>
        )}
        {result ? <div className="bkOk">{result}</div> : null}
        <ErrorNote text={action.error} />
        {monthsIntoYear(month) === 11 ? (
          <p className="bkMuted">
            {new Date(`${month}-15`).toLocaleString("en-US", { month: "long" })} is the last close of the year. Once it
            is locked, finish with{" "}
            <button className="acctLink" onClick={() => go("year")}>
              Tax time
            </button>
            .
          </p>
        ) : null}
      </Card>
    </div>
  );
}
