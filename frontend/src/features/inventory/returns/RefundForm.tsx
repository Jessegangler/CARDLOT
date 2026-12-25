// Refunding a sale we took the money for ourselves: a direct sale or one at a show. The rules are in refundLogic.ts.

import { Fragment, useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { todayLocal } from "../../performance/dateRange";
import { Field, FormCard } from "../lowValue/FormCard";
import { formatCents } from "../purchase/purchaseLogic";
import { PreviewTable } from "./PreviewTable";
import {
  PILE_REFUND_CASES,
  REFUND_CASES,
  buildRefundPreview,
  leftToRefund,
  openItems,
  openPileItems,
  type RefundCase,
} from "./refundLogic";
import { postRefund, type SaleRecord } from "./returnsApi";

/** An amount as a person would type it: 4000 cents is "40.00". */
function typed(cents: number): string {
  return cents === 0 ? "" : (cents / 100).toFixed(2);
}

interface RefundFormProps {
  sale: SaleRecord;
  /** Only the approver's entries post at once. */
  canPost: boolean;
  onSaved: (message: string) => void;
  onClose: () => void;
}

export function RefundForm({ sale, canPost, onSaved, onClose }: RefundFormProps) {
  const items = openItems(sale).filter((item) => leftToRefund(item) > 0);
  const pileItems = openPileItems(sale);
  const cases = items.length ? REFUND_CASES : PILE_REFUND_CASES;
  const onlyItem = items.length === 1 && pileItems.length === 0 ? items[0] : null;
  const [refundCase, setRefundCase] = useState<RefundCase>("coming_back");
  const [date, setDate] = useState(todayLocal);
  const [amounts, setAmounts] = useState<Record<number, string>>(() =>
    onlyItem ? { [onlyItem.id]: typed(leftToRefund(onlyItem)) } : {},
  );
  const [pile, setPile] = useState<Record<number, { amount: string; back: string }>>({});
  const changePile = (id: number, change: Partial<{ amount: string; back: string }>) =>
    setPile({ ...pile, [id]: { ...(pile[id] ?? { amount: "", back: "" }), ...change } });
  const [shipping, setShipping] = useState("");
  const [feeReturned, setFeeReturned] = useState("");
  const [disputeFee, setDisputeFee] = useState("");
  const { busy, error, run } = useAction();
  const preview = buildRefundPreview(sale, { refundCase, amounts, pile, shipping, feeReturned, disputeFee });
  const cancelled = refundCase === "cancelled";
  const shippingLeft = sale.shipping_cents - sale.shipping_refunded_cents;
  const tooEarly = date !== "" && date < sale.sale_date;

  const save = () =>
    run(async () => {
      await postRefund(sale, refundCase, preview, date, canPost);
      const what = cancelled ? "Sale cancelled" : preview.buyerGetsCents ? "Refund saved" : "Cards are back";
      onSaved(
        `${what}: ${formatCents(preview.buyerGetsCents)} back to the buyer.${canPost ? "" : " The approver posts it."}`,
      );
    });

  return (
    <FormCard
      title="Refund or cancel this sale"
      saveLabel={cancelled ? "Cancel the sale" : "Save the refund"}
      canSave={preview.canSave && date !== "" && !tooEarly}
      {...{ busy, error, onClose }}
      onSave={save}
    >
      <div className="purchase-grid">
        <label>
          <span className="lbl">What happened? *</span>
          <select className="in" value={refundCase} onChange={(e) => setRefundCase(e.target.value as RefundCase)}>
            {cases.map((each) => (
              <option key={each.value} value={each.value}>
                {each.label}
              </option>
            ))}
          </select>
        </label>
        <Field label="Date of the refund *" type="date" value={date} onChange={setDate} />
      </div>
      {cancelled ? null : (
        <div className="purchase-grid">
          {items.map((item) => (
            <Field
              key={item.id}
              label={`${item.serial}, refund of up to ${formatCents(leftToRefund(item))}`}
              value={amounts[item.id] ?? ""}
              onChange={(amount) => setAmounts({ ...amounts, [item.id]: amount })}
              placeholder="$0.00"
            />
          ))}
          {pileItems.map((item) => (
            <Fragment key={item.id}>
              <Field
                label={`${item.description}, refund of up to ${formatCents(leftToRefund(item))}`}
                value={pile[item.id]?.amount ?? ""}
                onChange={(amount) => changePile(item.id, { amount })}
                placeholder="$0.00"
              />
              <Field
                label={`How many came back, of ${item.count - item.returned}`}
                value={pile[item.id]?.back ?? ""}
                onChange={(back) => changePile(item.id, { back })}
                placeholder="0"
              />
            </Fragment>
          ))}
          {shippingLeft > 0 ? (
            <Field
              label={`Shipping, up to ${formatCents(shippingLeft)}`}
              value={shipping}
              onChange={setShipping}
              placeholder="$0.00"
            />
          ) : null}
          {sale.has_fees ? (
            <>
              <Field label="Fee given back to us" value={feeReturned} onChange={setFeeReturned} placeholder="$0.00" />
              <Field
                label="Dispute fee charged to us"
                value={disputeFee}
                onChange={setDisputeFee}
                placeholder="$0.00"
              />
            </>
          ) : null}
        </div>
      )}
      {sale.tax_cents > 0 && !cancelled ? (
        <div className="low-value-intro">Enter prices without tax. The Michigan tax on them is added below.</div>
      ) : null}
      <PreviewTable lines={preview.lines} />
      {preview.notes.map((note) => (
        <div key={note} className="low-value-intro">
          {note}
        </div>
      ))}
      <div className="low-value-intro">
        The buyer gets {formatCents(preview.buyerGetsCents)}. CARDLOT only records it: send the money yourself.
      </div>
      <div className="purchase-warning">Check it first. A saved refund has no undo button.</div>
      {tooEarly ? <div className="purchase-error">The refund can't be before the sale on {sale.sale_date}.</div> : null}
      {preview.problems.map((problem) => (
        <div key={problem} role="alert" className="purchase-error">
          {problem}
        </div>
      ))}
    </FormCard>
  );
}
