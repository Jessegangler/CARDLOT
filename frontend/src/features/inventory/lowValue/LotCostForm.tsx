// What a lot really cost, when only some of its cards are logged: the rest are low-value cards. Type the whole price or
// only the low-value part, and the other fills in. It marks cost that is in the pile already, so nothing is booked.

import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import type { Lot } from "../../performance/performanceApi";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import { Field, FormCard } from "./FormCard";
import { LotSelect } from "./LotSelect";
import { saveLotShare } from "./lowValueApi";
import { amountText, checkLotCost, parseCards } from "./lowValueLogic";

interface LotCostFormProps {
  /** The lots to pick from. A single one is picked already. */
  lots: Lot[];
  onSaved: (message: string) => void;
  onClose: () => void;
}

export function LotCostForm({ lots, onSaved, onClose }: LotCostFormProps) {
  const only = lots.length === 1 ? lots[0] : null;
  const [name, setName] = useState(only?.lot ?? "");
  const [total, setTotal] = useState(only ? totalText(only) : "");
  const [share, setShare] = useState(only ? shareText(only) : "");
  const [count, setCount] = useState(only?.low_value_cards?.toString() ?? "");
  const { busy, error, run } = useAction();
  const lot = lots.find((each) => each.lot === name) ?? null;
  const { shareCents, problem } = checkLotCost(lot, share, count);

  const pick = (next: string) => {
    const picked = lots.find((each) => each.lot === next);
    setName(next);
    setTotal(picked ? totalText(picked) : "");
    setShare(picked ? shareText(picked) : "");
    setCount(picked?.low_value_cards?.toString() ?? "");
  };
  /** The other box follows, or goes empty while this one is no amount. */
  const other = (text: string, change: number) => {
    const cents = text.trim() ? parseDollarsToCents(text) : null;
    return cents === null ? "" : amountText(cents + change);
  };
  const logged = lot?.logged_paid_cents ?? 0;
  const save = () =>
    run(async () => {
      await saveLotShare(name, shareCents, parseCards(count));
      onSaved(
        `You paid ${formatCents(logged + shareCents)} for ${name}, ${formatCents(shareCents)} of it in low-value cards.`,
      );
    });

  return (
    <FormCard
      title="What a lot cost"
      saveLabel="Save"
      canSave={lot !== null && share.trim() !== "" && !problem}
      {...{ busy, error, onClose }}
      onSave={save}
    >
      <div className="purchase-grid">
        <LotSelect label="Lot *" none="Pick one" lots={lots} value={name} onPick={pick} />
        <Field
          label="Paid for the whole lot"
          value={total}
          onChange={(text) => {
            setTotal(text);
            setShare(other(text, -logged));
          }}
          placeholder="$0.00"
        />
        <Field
          label="Low-value part of it"
          value={share}
          onChange={(text) => {
            setShare(text);
            setTotal(other(text, logged));
          }}
          placeholder="$0.00"
        />
        <Field label="How many low-value" value={count} onChange={setCount} placeholder="Optional" />
      </div>
      {lot ? (
        <div className="low-value-intro">
          The cards you logged from it were bought for {formatCents(logged)}. Leave shipping, fees and grading out.
        </div>
      ) : null}
      {problem ? <div className="purchase-error">{problem}</div> : null}
      <div className="low-value-intro">
        Fill in one amount, and the other follows. This books nothing. The low-value cards have to be in the pile first,
        because it takes their cost from there.
      </div>
    </FormCard>
  );
}

function totalText(lot: Lot): string {
  return lot.low_value_cost_cents ? amountText(lot.logged_paid_cents + lot.low_value_cost_cents) : "";
}

function shareText(lot: Lot): string {
  return lot.low_value_cost_cents ? amountText(lot.low_value_cost_cents) : "";
}
