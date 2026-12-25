// Taking low-value cards out by count: a binder becomes one card to sell; a giveaway is booked as advertising; lost ones
// as cost of goods sold.

import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { todayLocal } from "../../performance/dateRange";
import type { Lot } from "../../performance/performanceApi";
import { Field, FormCard } from "./FormCard";
import { LotSelect } from "./LotSelect";
import { giveAway, makeBinder, writeOffLowValue, type LowValueCards } from "./lowValueApi";
import { parseCards, takeOutNote, withLowValue } from "./lowValueLogic";

interface TakeOutProps {
  pool: LowValueCards;
  onSaved: (message: string) => void;
  onClose: () => void;
}

export function BinderForm({ pool, lots, onSaved, onClose }: TakeOutProps & { lots: Lot[] }) {
  const [lot, setLot] = useState("");
  const [count, setCount] = useState("");
  const [name, setName] = useState("");
  const [date, setDate] = useState(todayLocal);
  const { busy, error, run } = useAction();
  const cards = parseCards(count);
  const note = takeOutNote(pool, cards);
  const save = () =>
    run(async () => {
      const move = await makeBinder(date, cards!, name.trim(), lot, pool.pile_id);
      onSaved(`${move.binder_serial} is in the inventory, ready to sell.`);
    });
  return (
    <FormCard
      title="Make a binder to sell"
      saveLabel="Make the binder"
      canSave={note.ok && name.trim() !== "" && date !== ""}
      {...{ busy, error, onClose }}
      onSave={save}
    >
      <div className="purchase-grid">
        <Field label="Cards in it *" value={count} onChange={setCount} placeholder="How many" />
        <Field label="Name *" value={name} onChange={setName} placeholder="What to call the binder" />
        {pool.pile_id ? null : (
          <LotSelect
            label="Lot"
            none="Mixed, from several lots"
            lots={withLowValue(lots)}
            value={lot}
            onPick={setLot}
          />
        )}
        <Field label="Date *" type="date" value={date} onChange={setDate} />
      </div>
      <div className={note.ok ? "low-value-intro" : "purchase-error"}>{note.text}</div>
      <div className="low-value-intro">
        The binder becomes one card in the inventory. Sell it like any other: New sale, a card show, Whatnot or eBay.
        {pool.pile_id ? "" : "With a lot picked, what it sells for counts as money back for that lot."}
      </div>
    </FormCard>
  );
}

export function GiveawayForm({ pool, canPost, onSaved, onClose }: TakeOutProps & { canPost: boolean }) {
  const [count, setCount] = useState("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(todayLocal);
  const { busy, error, run } = useAction();
  const cards = parseCards(count);
  const note = takeOutNote(pool, cards);
  const save = () =>
    run(async () => {
      await giveAway(date, cards!, reason.trim(), canPost, pool.pile_id);
      onSaved(`${cards!.toLocaleString("en-US")} cards given away, booked as advertising.`);
    });
  return (
    <FormCard
      title="Give some away"
      saveLabel="Save the giveaway"
      canSave={note.ok && date !== ""}
      {...{ busy, error, onClose }}
      onSave={save}
    >
      <div className="purchase-grid">
        <Field label="Cards given away *" value={count} onChange={setCount} placeholder="How many" />
        <Field label="What for" value={reason} onChange={setReason} placeholder="Extra cards in eBay orders" />
        <Field label="Date *" type="date" value={date} onChange={setDate} />
      </div>
      <div className={note.ok ? "low-value-intro" : "purchase-error"}>{note.text}</div>
      <div className="low-value-intro">
        For a Whatnot stream, enter the giveaways on its show list instead, so they are not counted twice.
      </div>
    </FormCard>
  );
}

export function LostForm({ pool, canPost, onSaved, onClose }: TakeOutProps & { canPost: boolean }) {
  const [count, setCount] = useState("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(todayLocal);
  const { busy, error, run } = useAction();
  const cards = parseCards(count);
  const note = takeOutNote(pool, cards);
  const save = () =>
    run(async () => {
      await writeOffLowValue(date, cards!, reason.trim(), canPost, pool.pile_id);
      onSaved(`${cards!.toLocaleString("en-US")} low-value cards written off.`);
    });
  return (
    <FormCard
      title="Lost, damaged or thrown away"
      saveLabel="Write them off"
      canSave={note.ok && reason.trim() !== "" && date !== ""}
      {...{ busy, error, onClose }}
      onSave={save}
    >
      <div className="purchase-grid">
        <Field label="Cards *" value={count} onChange={setCount} placeholder="How many" />
        <Field label="What happened *" value={reason} onChange={setReason} placeholder="Water damage" />
        <Field label="Date *" type="date" value={date} onChange={setDate} />
      </div>
      <div className={note.ok ? "low-value-intro" : "purchase-error"}>{note.text}</div>
      <div className="low-value-intro">Their cost goes to Cost of Goods Sold.</div>
    </FormCard>
  );
}
