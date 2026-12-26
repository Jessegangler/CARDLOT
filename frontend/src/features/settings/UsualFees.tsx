// Settings › My business: what each way to be paid usually keeps (#493). The sale forms fill it in.

import { useState, type FormEvent } from "react";
import { paymentName } from "../../lib/moneyAccounts";
import { usualFees, type UsualFee } from "../../lib/usualFees";
import { useAction } from "../bookkeeping/useLoad";
import { mayWaitForFee, SALE_PAYMENT_LABELS, waysToBePaid } from "../inventory/sale/saleLogic";
import { parseDollarsToCents } from "../inventory/purchase/purchaseLogic";
import { saveUsualFees } from "./businessApi";

/** As typed. */
interface Typed {
  percent: string;
  fixed: string;
}

const typedOf = (fee: UsualFee | undefined): Typed => ({
  percent: fee && fee.percent !== "0" ? fee.percent : "",
  fixed: fee?.fixed_cents ? (fee.fixed_cents / 100).toFixed(2) : "",
});

/** PayPal, Venmo and the business's own money accounts. Cash and Zelle keep nothing. */
const waysWithFee = () =>
  waysToBePaid()
    .map(([payment]) => payment)
    .filter((payment) => mayWaitForFee(payment) || payment.startsWith("account:"));

export function UsualFees({ say, reload }: { say: (text: string) => void; reload: () => void }) {
  const [changed, setChanged] = useState<Record<string, Typed>>({});
  const saving = useAction();
  const typed = (payment: string) => changed[payment] ?? typedOf(usualFees()[payment]);
  const change = (payment: string, part: Partial<Typed>) =>
    setChanged({ ...changed, [payment]: { ...typed(payment), ...part } });
  const save = (event: FormEvent) => {
    event.preventDefault();
    void saving.run(async () => {
      const fees = waysWithFee().map((payment) => {
        const { percent, fixed } = typed(payment);
        const cents = parseDollarsToCents(fixed);
        if (cents === null) throw new Error("Type the fixed fee as dollars, such as 0.30.");
        return [payment, { percent: percent.trim() || "0", fixed_cents: cents }] as const;
      });
      await saveUsualFees(Object.fromEntries(fees));
      setChanged({});
      say("Usual fees saved. New sales fill them in.");
    }, reload);
  };

  return (
    <form className="card set-card" onSubmit={save} aria-label="Usual fees">
      <div>
        <b>What each way to pay keeps</b>
        <div className="set-about">
          The usual fee of an app or a card reader, of everything the buyer pays. A sale fills it in and you can change
          it there. Leave both empty for no fee. Another app or a card reader is an account you add in Bookkeeping, in
          the chart of accounts.
        </div>
      </div>
      {waysWithFee().map((payment) => {
        const name = paymentName(payment, SALE_PAYMENT_LABELS);
        return (
          <div key={payment} className="set-row">
            <div>{name}</div>
            <div className="set-row-buttons">
              <input
                className="in set-select"
                aria-label={`Percentage ${name} keeps`}
                placeholder="%"
                inputMode="decimal"
                maxLength={6}
                value={typed(payment).percent}
                onChange={(event) => change(payment, { percent: event.target.value })}
              />
              <input
                className="in set-select"
                aria-label={`Fixed fee of ${name} in dollars`}
                placeholder="+ $ for each sale"
                inputMode="decimal"
                maxLength={7}
                value={typed(payment).fixed}
                onChange={(event) => change(payment, { fixed: event.target.value })}
              />
            </div>
          </div>
        );
      })}
      <button className="btn" disabled={saving.busy || !Object.keys(changed).length}>
        Save the fees
      </button>
      {saving.error ? (
        <div role="alert" className="set-error">
          {saving.error}
        </div>
      ) : null}
    </form>
  );
}
