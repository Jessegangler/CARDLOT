/**
 * Add account, Add bank account, and edit an account (clicking its name), like Xero's account dialogs.
 * A money account needs only a name. A credit card is one of its own kind: what is bought on it is owed (#432).
 */

import { useState } from "react";
import { booksApi, type Account, type AccountInput, type AccountOptions } from "../../api";
import { ErrorNote, Field, Modal } from "../../ui";
import { useAction } from "../../useLoad";

const BANK_TYPE = "Bank";
const CREDIT_CARD_TYPE = "Credit Card";
const MONEY_ACCOUNT_KINDS = [
  { type: BANK_TYPE, label: "Bank account, cash box or payment app" },
  { type: CREDIT_CARD_TYPE, label: "Credit card" },
];
const DEFAULT_TAX_RATE = "Tax Exempt (0%)";

export type AccountFormMode = { kind: "add" } | { kind: "add-bank" } | { kind: "edit"; account: Account };

export function AccountFormModal({
  mode,
  options,
  onClose,
  onSaved,
}: {
  mode: AccountFormMode;
  options: Pick<AccountOptions, "tax_rates" | "account_types">;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [input, setInput] = useState<AccountInput>(() => startingInput(mode));
  const save = useAction();
  const isBank = MONEY_ACCOUNT_KINDS.some(({ type }) => type === input.xero_type);
  const lockedByRules = mode.kind === "edit" && mode.account.used_by_posting_rules;
  const set = (changes: Partial<AccountInput>) => setInput((current) => ({ ...current, ...changes }));

  function submit() {
    const cleaned = { ...input, code: input.code?.trim() || null };
    save.run(
      () => (mode.kind === "edit" ? booksApi.updateAccount(mode.account.id, cleaned) : booksApi.createAccount(cleaned)),
      onSaved,
    );
  }

  return (
    <Modal
      title={TITLES[mode.kind]}
      onClose={onClose}
      footer={
        <>
          <button className="btn2" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" disabled={save.busy || !input.name.trim()} onClick={submit}>
            Save
          </button>
        </>
      }
    >
      {mode.kind !== "add-bank" ? (
        <Field label="Account type">
          <select className="in" value={input.xero_type} onChange={(e) => set({ xero_type: e.target.value })}>
            {options.account_types.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
        </Field>
      ) : (
        <Field label="What is it?">
          <select className="in" value={input.xero_type} onChange={(e) => set({ xero_type: e.target.value })}>
            {MONEY_ACCOUNT_KINDS.map(({ type, label }) => (
              <option key={type} value={type}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field
        label={isBank ? "Code (optional)" : "Code"}
        hint={
          lockedByRules ? "CARDLOT books to this account by itself, so its code and name stay as they are." : undefined
        }
      >
        <input
          className="in"
          value={input.code ?? ""}
          disabled={lockedByRules}
          onChange={(e) => set({ code: e.target.value })}
        />
      </Field>
      <Field label={isBank ? "Account name" : "Name"}>
        <input
          className="in"
          value={input.name}
          disabled={lockedByRules}
          onChange={(e) => set({ name: e.target.value })}
        />
      </Field>
      {isBank ? (
        <Field label="Account number" hint="As your bank shows it; the last 4 digits are enough.">
          <input
            className="in"
            value={input.bank_account_number}
            onChange={(e) => set({ bank_account_number: e.target.value })}
          />
        </Field>
      ) : (
        <>
          <Field label="Description (optional)">
            <textarea
              className="in"
              rows={3}
              value={input.description}
              onChange={(e) => set({ description: e.target.value })}
            />
          </Field>
          <Field label="Tax">
            <select className="in" value={input.tax_rate} onChange={(e) => set({ tax_rate: e.target.value })}>
              {options.tax_rates.map((rate) => (
                <option key={rate}>{rate}</option>
              ))}
            </select>
          </Field>
        </>
      )}
      <ErrorNote text={save.error} />
    </Modal>
  );
}

const TITLES: Record<AccountFormMode["kind"], string> = {
  add: "Add new account",
  "add-bank": "Add bank account or credit card",
  edit: "Edit account details",
};

function startingInput(mode: AccountFormMode): AccountInput {
  if (mode.kind === "edit") {
    const { name, xero_type, code, description, tax_rate, bank_account_number } = mode.account;
    return { name, xero_type, code, description, tax_rate, bank_account_number };
  }
  return {
    name: "",
    xero_type: mode.kind === "add-bank" ? BANK_TYPE : "Expense",
    code: "",
    description: "",
    tax_rate: DEFAULT_TAX_RATE,
    bank_account_number: "",
  };
}
