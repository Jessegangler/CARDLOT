/**
 * Accounting › Bank rules (B7 B): the rules Reconcile saves ("text USPS → 5300 Postage"), to read, change, add
 * and delete. A rule only suggests an account on a matching statement line; a person still clicks OK.
 */

import { useState, type FormEvent } from "react";
import { booksApi, type BankRule, type BankRuleInput } from "../api";
import { accountLabel } from "../format";
import type { ScreenProps } from "../navigation";
import { Card, ErrorNote, LoadState } from "../ui";
import { useAction, useLoad } from "../useLoad";

const BLANK: BankRuleInput = { pattern: "", account_id: 0, description: "" };

export function BankRulesScreen({ isApprover }: ScreenProps) {
  const rules = useLoad(() => booksApi.rules());
  const accounts = useLoad(() => booksApi.accounts());
  const save = useAction();
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [form, setForm] = useState<BankRuleInput>(BLANK);
  const activeAccounts = (accounts.data ?? []).filter((account) => account.active);

  function open(rule: BankRule | null) {
    setEditing(rule ? rule.id : "new");
    setForm(rule ? { pattern: rule.pattern, account_id: rule.account_id, description: rule.description } : BLANK);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    save.run(async () => {
      await (editing === "new" ? booksApi.addRule(form) : booksApi.updateRule(editing as number, form));
      setEditing(null);
    }, rules.reload);
  }

  const ruleForm = (
    <form className="bkRow" onSubmit={submit}>
      <input
        className="in"
        aria-label="Text on the statement line"
        placeholder="Text on the statement line, e.g. USPS"
        maxLength={120}
        value={form.pattern}
        onChange={(e) => setForm({ ...form, pattern: e.target.value })}
      />
      <select
        className="in"
        aria-label="Account"
        value={form.account_id || ""}
        onChange={(e) => setForm({ ...form, account_id: Number(e.target.value) })}
      >
        <option value="">Choose an account</option>
        {activeAccounts.map((account) => (
          <option key={account.id} value={account.id}>
            {accountLabel(account)}
          </option>
        ))}
      </select>
      <input
        className="in"
        aria-label="Description"
        placeholder="Description (optional)"
        maxLength={255}
        value={form.description}
        onChange={(e) => setForm({ ...form, description: e.target.value })}
      />
      <button type="submit" className="btn" disabled={save.busy || !form.pattern.trim() || !form.account_id}>
        Save
      </button>
      <button type="button" className="btn2" onClick={() => setEditing(null)}>
        Cancel
      </button>
    </form>
  );

  return (
    <Card title="Bank rules" flow="B7 B">
      {isApprover && editing === null ? (
        <button className="btn" onClick={() => open(null)}>
          New rule
        </button>
      ) : null}
      {editing === "new" ? ruleForm : null}
      <ErrorNote text={save.error || accounts.error} />
      <LoadState
        {...rules}
        empty={rules.data?.length === 0}
        emptyText="No rules yet. Reconcile saves one when you fill in Remember on a statement line."
      >
        <table className="bkTable bkStack">
          <thead>
            <tr>
              <th>When the line contains</th>
              <th>Suggest</th>
              <th>Description</th>
              {isApprover ? <th /> : null}
            </tr>
          </thead>
          <tbody>
            {(rules.data ?? []).map((rule) =>
              editing === rule.id ? (
                <tr key={rule.id}>
                  <td colSpan={4}>{ruleForm}</td>
                </tr>
              ) : (
                <tr key={rule.id}>
                  <td className="bkStackName">{rule.pattern}</td>
                  <td data-label="Suggest">{accountLabel({ code: rule.account_code, name: rule.account_name })}</td>
                  <td>{rule.description}</td>
                  {isApprover ? (
                    <td className="num">
                      <button className="acctLink" onClick={() => open(rule)}>
                        Edit
                      </button>{" "}
                      <button
                        className="acctLink"
                        disabled={save.busy}
                        onClick={() => save.run(() => booksApi.deleteRule(rule.id), rules.reload)}
                      >
                        Delete
                      </button>
                    </td>
                  ) : null}
                </tr>
              ),
            )}
          </tbody>
        </table>
      </LoadState>
    </Card>
  );
}
