// What an app or a card reader keeps of a sale. The usual fee from Settings is filled in until someone types another one.

import { feeText, keepsFee, mayWaitForFee, type SalePayment } from "./saleLogic";

interface Props {
  payment: SalePayment;
  /** What the buyer pays in all. */
  totalCents: number;
  /** Null until someone types here. */
  typed: string | null;
  setTyped: (fee: string) => void;
}

export function FeeBox({ payment, totalCents, typed, setTyped }: Props) {
  if (!keepsFee(payment)) return null;
  return (
    <label>
      <span className="lbl">Fee they kept{mayWaitForFee(payment) ? " (leave empty if not known yet)" : ""}</span>
      <input
        className="in"
        value={feeText(payment, typed, totalCents)}
        onChange={(e) => setTyped(e.target.value)}
        placeholder="$0.00"
        inputMode="decimal"
      />
    </label>
  );
}
