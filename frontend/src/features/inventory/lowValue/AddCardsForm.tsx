// Putting cards in the low-value pool, and correcting that later. The one question that matters for the books: is their cost in there already?

import { useState } from "react";
import { useAction } from "../../bookkeeping/useLoad";
import { todayLocal } from "../../performance/dateRange";
import {
  PARTNER_LABELS,
  PAYMENT_LABELS,
  formatCents,
  parseDollarsToCents,
  type PartnerName,
  type PaymentMethod,
  type PersonalPaymentChoice,
} from "../purchase/purchaseLogic";
import { Field, FormCard } from "./FormCard";
import { addLowValueCards, changeAdded, type LowValueCards, type LowValueMove } from "./lowValueApi";
import { alreadyInBooksWarning, amountText, parseCards } from "./lowValueLogic";

const IN_BOOKS = "in_books";
const AS_IT_WAS = "as_it_was";
type CostSource = "" | typeof IN_BOOKS | typeof AS_IT_WAS | PaymentMethod;

interface AddCardsFormProps {
  pool: LowValueCards;
  /** The cards to correct. Left out when they are new. */
  added?: LowValueMove;
  /** Whose cards they are, which have no cost. "" is ours. */
  owner?: string;
  /** Lots to suggest. */
  lots: string[];
  /** Only the approver's entries post at once. */
  canPost: boolean;
  onSaved: (message: string) => void;
  onClose: () => void;
}

export function AddCardsForm({ pool, added, owner = "", lots, canPost, onSaved, onClose }: AddCardsFormProps) {
  const [count, setCount] = useState(added ? added.cards.toLocaleString("en-US") : "");
  const [cost, setCost] = useState(added ? amountText(added.cost_cents ?? 0) : owner ? "0" : "");
  const [date, setDate] = useState(() => added?.move_date ?? todayLocal());
  const [note, setNote] = useState(added?.note ?? "");
  const [lot, setLot] = useState(added?.lot ?? "");
  const [source, setSource] = useState<CostSource>(added ? AS_IT_WAS : owner ? IN_BOOKS : "");
  const [partner, setPartner] = useState<PartnerName>("jesse");
  const [choice, setChoice] = useState<PersonalPaymentChoice>(null);
  const { busy, error, run } = useAction();

  const cards = parseCards(count);
  const costCents = cost.trim() === "" ? null : parseDollarsToCents(cost);
  const partnerPaid = source === "partner_personal";
  const warning =
    !owner && source === IN_BOOKS && costCents !== null ? alreadyInBooksWarning(pool.books, costCents) : "";
  const canSave =
    cards !== null && costCents !== null && date !== "" && source !== "" && (!partnerPaid || choice !== null);

  const save = () =>
    run(async () => {
      if (cards === null || costCents === null || source === "") return;
      const request = {
        move_date: date,
        cards,
        cost_cents: costCents,
        note: note.trim(),
        lot: lot.trim(),
        pile_id: pool.pile_id,
        payment:
          source === IN_BOOKS || source === AS_IT_WAS
            ? null
            : { method: source, partner: partnerPaid ? partner : null, personal_choice: partnerPaid ? choice : null },
        post_now: canPost,
      };
      if (added) await changeAdded(added.id, { ...request, keep_payment: source === AS_IT_WAS });
      else await addLowValueCards(request);
      const what = added ? "Changed to" : "Added";
      const worth = owner ? ` of ${owner}` : `, ${formatCents(costCents)} in total`;
      onSaved(`${what} ${cards.toLocaleString("en-US")} low-value cards${worth}.`);
    });

  return (
    <FormCard
      title={added ? "Change these cards" : "Add low-value cards"}
      saveLabel={added ? "Save the changes" : "Add the cards"}
      {...{ canSave, busy, error, onClose }}
      onSave={save}
    >
      <div className="purchase-grid">
        <Field label="How many cards *" value={count} onChange={setCount} placeholder="How many you counted" />
        {owner ? null : (
          <Field label="Total cost of all of them *" value={cost} onChange={setCost} placeholder="$0.00" />
        )}
        <Field label={owner ? "Came in on *" : "Date bought *"} type="date" value={date} onChange={setDate} />
        {pool.pile_id ? null : (
          <Field
            label="Lot, if they are all from one"
            value={lot}
            onChange={setLot}
            choices={lots}
            placeholder="Leave empty if mixed"
          />
        )}
        <Field label="Note" value={note} onChange={setNote} placeholder="Where they came from" />
        <label hidden={Boolean(owner)}>
          <span className="lbl">Is that cost in the books already? *</span>
          <select className="in" value={source} onChange={(e) => setSource(e.target.value as CostSource)}>
            {added ? <option value={AS_IT_WAS}>Keep it as it was saved</option> : <option value="">Pick one</option>}
            <option value={IN_BOOKS}>Yes, it is in Card Inventory (1290)</option>
            {Object.entries(PAYMENT_LABELS).map(([method, label]) => (
              <option key={method} value={method}>
                No, book it now: {label}
              </option>
            ))}
          </select>
        </label>
        {partnerPaid ? (
          <>
            <label>
              <span className="lbl">Which partner paid *</span>
              <select className="in" value={partner} onChange={(e) => setPartner(e.target.value as PartnerName)}>
                {Object.entries(PARTNER_LABELS).map(([name, label]) => (
                  <option key={name} value={name}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="lbl">Pay back, or add to capital? *</span>
              <select
                className="in"
                value={choice ?? ""}
                onChange={(e) => setChoice((e.target.value || null) as PersonalPaymentChoice)}
              >
                <option value="">Pick one</option>
                <option value="pay_back">Pay them back</option>
                <option value="add_to_capital">Add to their capital</option>
              </select>
            </label>
          </>
        ) : null}
      </div>
      {pool.books ? (
        <div className="low-value-intro" hidden={Boolean(owner)}>
          The books hold {formatCents(pool.books.inventory_account_cents)} in Card Inventory. The cards in the app cost{" "}
          {formatCents(pool.books.cards_cost_cents + (pool.cost_cents ?? 0))}.
        </div>
      ) : null}
      {warning ? <div className="purchase-warning">{warning}</div> : null}
    </FormCard>
  );
}
