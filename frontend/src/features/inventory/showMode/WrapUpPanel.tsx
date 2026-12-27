// "Finish event": anything that isn't finished comes first, then the cash is counted, then the show closes.

import { useState } from "react";
import { signedCents } from "../dashboard/summaryLogic";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { describeDifference } from "../showCash/showCashLogic";

interface WrapUpPanelProps {
  /** False: nothing is counted. */
  hasCashBox: boolean;
  /** What should be in the box. Left out for someone who may not see what was paid for the buys (#582). */
  expectedCents?: number;
  /** What still has to be finished, each with the button that goes there. */
  unfinished: { what: string; button: string; go: () => void }[];
  busy: boolean;
  onClose: (countedCents: number | null) => void;
}

export function WrapUpPanel({ hasCashBox, expectedCents, unfinished, busy, onClose }: WrapUpPanelProps) {
  const [counted, setCounted] = useState("");
  const cents = counted.trim() ? parseDollarsToCents(counted) : null;
  if (unfinished.length > 0) {
    return (
      <div>
        <div className="lbl">Finish these first</div>
        {unfinished.map(({ what, button, go }) => (
          <div key={what} role="alert" className="show-mode-line">
            <span className="show-mode-what">{what}</span>
            <button className="btn" disabled={busy} onClick={go}>
              {button}
            </button>
          </div>
        ))}
      </div>
    );
  }
  if (!hasCashBox) {
    return (
      <>
        <div>This event has no cash box, so there is nothing to count.</div>
        <button className="btn show-mode-big" disabled={busy} onClick={() => onClose(null)}>
          {busy ? "Finishing…" : "Finish event"}
        </button>
      </>
    );
  }
  return (
    <>
      <div>
        Count the cash in the box.
        {expectedCents === undefined ? "" : ` It should be ${signedCents(expectedCents)}.`}
      </div>
      <input
        className="in show-mode-total"
        value={counted}
        onChange={(e) => setCounted(e.target.value)}
        placeholder="Cash counted"
        inputMode="decimal"
        aria-label="Cash counted"
      />
      {cents === null || expectedCents === undefined ? null : (
        <div role="status">
          <b>{describeDifference(cents - expectedCents, formatCents)}</b>
        </div>
      )}
      <button
        className="btn show-mode-big"
        disabled={cents === null || cents < 0 || busy}
        onClick={() => onClose(cents ?? 0)}
      >
        {busy ? "Finishing…" : "Finish event"}
      </button>
    </>
  );
}
