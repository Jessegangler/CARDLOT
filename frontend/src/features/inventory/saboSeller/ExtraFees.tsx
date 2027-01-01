// What eBay charges for putting this listing up, as eBay itself says it. Asked with a click, because eBay only answers
// about a listing it has got: CARDLOT makes it there without putting it up.

import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { formatCents } from "../purchase/purchaseLogic";
import type { ListingFee } from "./saboSellerApi";
import { feeName } from "./sellingWay";

/** Give it a `key` of the choices on the form, so an answer about other choices goes away. */
export function ExtraFees({ ask, disabled }: { ask: () => Promise<ListingFee[]>; disabled: boolean }) {
  const [fees, setFees] = useState<ListingFee[] | null>(null);
  const { busy, error, run } = useAction();
  return (
    <div>
      {fees === null ? (
        <button className="linkish" disabled={busy || disabled} onClick={() => run(async () => setFees(await ask()))}>
          {busy ? "Asking eBay…" : "What does eBay charge to put it up?"}
        </button>
      ) : (
        <div className="saboSeller-block" role="status">
          {fees.length
            ? `To put it up, eBay charges: ${fees.map((fee) => `${feeName(fee.name)} ${formatCents(fee.amount_cents)}`).join(", ")}.`
            : "eBay charges nothing to put it up."}{" "}
          When it sells, eBay also takes its share.
        </div>
      )}
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
    </div>
  );
}
