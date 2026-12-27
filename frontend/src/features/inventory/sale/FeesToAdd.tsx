// PayPal and Venmo sales saved without the fee they kept (#272, part 5): type it here, once. Until then their profit is
// before fees.

import { paymentName } from "../../../lib/moneyAccounts";
import { useState } from "react";
import { can } from "../../../lib/whoIsIn";
import { useAction, useLoad } from "../../bookkeeping/useLoad";
import { todayLocal } from "../../performance/dateRange";
import { formatCents } from "../purchase/purchaseLogic";
import { addSaleFee, loadSalesWithoutFee, type SaleWithoutFee } from "./saleApi";
import { readSaleFee, SALE_PAYMENT_LABELS } from "./saleLogic";

export function FeesToAdd({ canPost }: { canPost: boolean }) {
  const sales = useLoad(loadSalesWithoutFee);
  if (!sales.data?.length) return null;
  return (
    <details className="sale-fees">
      <summary>
        Fee not entered yet: {sales.data.length} {sales.data.length === 1 ? "sale" : "sales"}
      </summary>
      {sales.data.map((sale) => (
        <FeeRow key={sale.sale_id} sale={sale} canPost={canPost} onAdded={sales.reload} />
      ))}
    </details>
  );
}

function FeeRow({ sale, canPost, onAdded }: { sale: SaleWithoutFee; canPost: boolean; onAdded: () => void }) {
  const [typed, setTyped] = useState("");
  const add = useAction();
  const fee = readSaleFee(sale.payment_method, typed, sale.received_cents);
  const problem = fee.problem || add.error;
  const save = () => add.run(() => addSaleFee(sale.sale_id, fee.cents ?? 0, todayLocal(), canPost), onAdded);
  return (
    <div className="purchase-card-row">
      <span className="purchase-card-name">
        {sale.reference}, {sale.sale_date}: {formatCents(sale.received_cents)} by{" "}
        {paymentName(sale.payment_method, SALE_PAYMENT_LABELS)}
      </span>
      <input
        className="in purchase-card-price"
        hidden={!can("sell")}
        inputMode="decimal"
        placeholder="Fee they kept"
        aria-label={`Fee kept on ${sale.reference}`}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
      />
      <button className="btn2" hidden={!can("sell")} disabled={add.busy || fee.cents === null} onClick={save}>
        Add the fee
      </button>
      {problem ? (
        <span role="alert" className="purchase-error">
          {problem}
        </span>
      ) : null}
    </div>
  );
}
