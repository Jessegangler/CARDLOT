// Settings › My business: the kinds of expense and the account each goes to (#586). Only for who may change them.

import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import {
  addExpenseKind,
  changeExpenseKind,
  loadAccountChoices,
  loadExpenseKinds,
  type AccountChoice,
  type ExpenseKind,
  type ExpenseKindChange,
} from "../operations/expense/expenseKindsApi";
import { UNKNOWN_KIND } from "../operations/expense/expenseLogic";

const LONGEST_NAME = 60;

export function ExpenseKinds() {
  const kinds = useLoad(loadExpenseKinds);
  const accounts = useLoad(loadAccountChoices);
  const change = useAction();
  const [name, setName] = useState("");
  const [account, setAccount] = useState("");
  const choices = accounts.data ?? [];
  const problem = change.error || kinds.error || accounts.error;

  const add = (event: FormEvent) => {
    event.preventDefault();
    void change.run(async () => {
      await addExpenseKind(name, account);
      setName("");
      setAccount("");
    }, kinds.reload);
  };

  return (
    <section className="card set-card">
      <div>
        <b>Kinds of expense, and the account each goes to</b>
        <div className="set-about">A change counts for new expenses. Those already saved stay as they are.</div>
      </div>
      {(kinds.data ?? []).map((kind) => (
        <KindRow
          key={`${kind.key} ${kind.name}`}
          kind={kind}
          choices={choices}
          busy={change.busy}
          save={(changes) => void change.run(() => changeExpenseKind(kind.key, changes), kinds.reload)}
        />
      ))}
      <form className="set-row" onSubmit={add}>
        <input
          className="in"
          aria-label="New kind of expense"
          placeholder="New kind"
          value={name}
          maxLength={LONGEST_NAME}
          onChange={(e) => setName(e.target.value)}
        />
        <select
          className="in set-select"
          aria-label="Account of the new kind"
          value={account}
          onChange={(e) => setAccount(e.target.value)}
        >
          <option value="">Pick its account</option>
          <AccountOptions choices={choices} />
        </select>
        <button className="btn" disabled={change.busy || !name.trim() || !account}>
          Add kind
        </button>
      </form>
      {problem ? (
        <div role="alert" className="set-error">
          {problem}
        </div>
      ) : null}
    </section>
  );
}

function KindRow(props: {
  kind: ExpenseKind;
  choices: AccountChoice[];
  busy: boolean;
  save: (changes: ExpenseKindChange) => void;
}) {
  const { kind, choices, busy, save } = props;
  const [name, setName] = useState(kind.name);
  const isUnknown = kind.key === UNKNOWN_KIND;
  // The account it has now stays in the list, also when it can't be picked again.
  const isChoice = choices.some((choice) => choice.code === kind.account_code);
  return (
    <div className="set-row">
      <input
        className="in"
        aria-label={`Name of ${kind.name}`}
        value={name}
        maxLength={LONGEST_NAME}
        disabled={busy}
        onChange={(e) => setName(e.target.value)}
      />
      {name !== kind.name ? (
        <button className="btn" disabled={busy || !name.trim()} onClick={() => save({ name })}>
          Rename
        </button>
      ) : null}
      <select
        className="in set-select"
        aria-label={`Account of ${kind.name}`}
        value={kind.account_code}
        disabled={busy || isUnknown}
        onChange={(e) => save({ account_code: e.target.value })}
      >
        {isChoice ? null : <option value={kind.account_code}>{kind.account}</option>}
        <AccountOptions choices={choices} />
      </select>
      {isUnknown ? null : (
        <button
          className="btn2"
          aria-label={`${kind.hidden ? "Show" : "Hide"} ${kind.name}`}
          disabled={busy}
          onClick={() => save({ hidden: !kind.hidden })}
        >
          {kind.hidden ? "Show" : "Hide"}
        </button>
      )}
      {kind.hidden ? <span>Hidden: its past expenses stay.</span> : null}
    </div>
  );
}

function AccountOptions({ choices }: { choices: AccountChoice[] }) {
  return choices.map((choice) => (
    <option key={choice.code} value={choice.code}>
      {choice.label}
    </option>
  ));
}
