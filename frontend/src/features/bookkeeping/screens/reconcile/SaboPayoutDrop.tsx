/**
 * Sabo in Reconcile: on an eBay or Whatnot deposit, drop the payout CSV and Sabo imports the payout, books it
 * and matches it to this line. A payout that needs a look (an order with no card) waits in Payouts instead.
 */

import { useState } from "react";
import { booksApi, type FeedLine, type PayoutSummary } from "../../api";
import { money } from "../../format";
import { ErrorNote } from "../../ui";
import { useAction } from "../../useLoad";

interface SaboPayoutDropProps {
  line: FeedLine;
  onReconciled: () => void;
  onOpenPayout: (payoutId: number) => void;
}

export function SaboPayoutDrop({ line, onReconciled, onOpenPayout }: SaboPayoutDropProps) {
  const upload = useAction();
  const [waiting, setWaiting] = useState<PayoutSummary | null>(null);

  function send(file: File | undefined) {
    if (!file) return;
    upload.run(async () => {
      const result = await booksApi.reconcileWithPayoutFile(line.id, file);
      if (result.reconciled) onReconciled();
      else setWaiting(result.payout);
    });
  }

  return (
    <div className="recSabo">
      <span className="sbAv" aria-hidden="true" />
      <div>
        {waiting ? (
          <>
            Payout {waiting.payout_ref} ({money(waiting.net_cents)}) is in, but an order needs a look before it can be
            booked.{" "}
            <button className="acctLink" onClick={() => onOpenPayout(waiting.id)}>
              Review it in Payouts
            </button>
            , then come back and OK the suggested match.
          </>
        ) : (
          <label className="recSaboDrop">
            {upload.busy
              ? "Sabo is reading the payout…"
              : "Sabo: drop the payout CSV for this deposit and it will be booked and matched for you."}
            <input
              type="file"
              accept=".csv"
              aria-label="Payout CSV for this deposit"
              disabled={upload.busy}
              onChange={(e) => {
                send(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        )}
        <ErrorNote text={upload.error} />
      </div>
    </div>
  );
}
