/** Starting without books: a few amounts in plain words. What is left over is the owners' own money, and it is shown. */

import { useState } from "react";
import { uses } from "../../../../lib/features";
import type { StartingBalances } from "../../api";
import { money, parseMoney } from "../../format";
import { ErrorNote } from "../../ui";
import type { FormProps } from "./BalancesFromFile";
import { lineFor, linesFromTyped, problemWith, totals, type TypedAmount } from "./startLogic";

const EMPTY: TypedAmount = { name: "", amount: "" };

export function BalancesTyped({ chart, status, balanceDate, busy, onSave }: FormProps & { status: StartingBalances }) {
  const [accounts, setAccounts] = useState<TypedAmount[]>([EMPTY]);
  const [debts, setDebts] = useState<TypedAmount[]>([EMPTY]);
  const [cards, setCards] = useState(() => (status.cards_cost_cents ? money(status.cards_cost_cents) : ""));
  const [onTheWay, setOnTheWay] = useState("");
  const [salesTax, setSalesTax] = useState("");

  const problem = problemWith([...accounts, ...debts], [cards, onTheWay, salesTax]);
  const cents = (text: string) => parseMoney(text) ?? 0;
  const lines = [
    ...linesFromTyped(accounts, false, chart),
    ...lineFor(status.cards_account_id, cents(cards)),
    ...lineFor(status.on_the_way_account_id, cents(onTheWay)),
    ...linesFromTyped(debts, true, chart),
    ...lineFor(status.sales_tax_account_id, -cents(salesTax)),
  ];
  const { debits, credits, difference } = totals(lines);
  const moneyAccounts = chart.accounts.filter((account) => account.is_bank && account.active);
  return (
    <>
      <datalist id="startMoneyAccounts">
        {moneyAccounts.map((account) => (
          <option key={account.id} value={account.name} />
        ))}
      </datalist>
      <AmountList
        title="Money you had"
        hint="Each bank account, cash box, PayPal and so on."
        placeholder="Such as Checking"
        list="startMoneyAccounts"
        rows={accounts}
        onChange={setAccounts}
      />
      <div className="recCreate">
        <Amount
          label="What your unsold cards cost you"
          hint={
            status.cards_cost_cents
              ? "From the cards in your inventory."
              : "Easier: bring in your cards first, under Inventory. CARDLOT then fills this in."
          }
          value={cards}
          onChange={setCards}
        />
        <Amount
          label="Money still on its way to you"
          hint={`Such as ${uses("ebay") ? "an eBay payout" : "a payment"} for cards you had already sold.`}
          value={onTheWay}
          onChange={setOnTheWay}
        />
        <Amount
          label="Sales tax you collected and still have to pay"
          hint="Leave it empty if there is none."
          value={salesTax}
          onChange={setSalesTax}
        />
      </div>
      <AmountList
        title="Money you owed"
        hint="Each credit card and loan of the business."
        placeholder="Such as Visa card"
        rows={debts}
        onChange={setDebts}
      />
      <ErrorNote text={problem} />
      {!problem && lines.length ? (
        <p>
          You had {money(debits)} and owed {money(credits)}. The rest,{" "}
          <b>
            {money(difference)}, is {difference < 0 ? "what the owners are behind" : "the owners' own money"}
          </b>{" "}
          in the business.
        </p>
      ) : null}
      <button
        className="btn startSave"
        disabled={busy || !balanceDate || Boolean(problem) || !lines.length}
        onClick={() => onSave({ lines, rest_to_owners: true })}
      >
        {busy ? "Saving…" : "Start my books with this"}
      </button>
    </>
  );
}

interface AmountListProps {
  title: string;
  hint: string;
  placeholder: string;
  list?: string;
  rows: TypedAmount[];
  onChange: (rows: TypedAmount[]) => void;
}

function AmountList({ title, hint, placeholder, list, rows, onChange }: AmountListProps) {
  function change(index: number, changes: Partial<TypedAmount>) {
    onChange(rows.map((row, place) => (place === index ? { ...row, ...changes } : row)));
  }
  return (
    <fieldset className="startList">
      <legend>{title}</legend>
      <span className="bkMuted">{hint}</span>
      {rows.map((row, index) => (
        <div key={index} className="startListRow">
          <input
            className="in"
            aria-label={`${title}: name ${index + 1}`}
            placeholder={placeholder}
            list={list}
            value={row.name}
            onChange={(e) => change(index, { name: e.target.value })}
          />
          <input
            className="in"
            aria-label={`${title}: amount ${index + 1}`}
            placeholder="$0.00"
            inputMode="decimal"
            value={row.amount}
            onChange={(e) => change(index, { amount: e.target.value })}
          />
        </div>
      ))}
      <button className="acctLink" type="button" onClick={() => onChange([...rows, EMPTY])}>
        + Add another
      </button>
    </fieldset>
  );
}

interface AmountProps {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
}

function Amount({ label, hint, value, onChange }: AmountProps) {
  return (
    <label className="recField">
      <span>{label}</span>
      <input
        className="in"
        placeholder="$0.00"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className="bkMuted">{hint}</span>
    </label>
  );
}
