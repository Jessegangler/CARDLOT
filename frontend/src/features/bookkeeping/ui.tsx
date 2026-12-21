/** Small building blocks shared by the bookkeeping screens. */

import type { ReactNode } from "react";
import type { Account } from "./api";
import { accountLabel } from "./format";

/** Loading, error and empty states, in that order; otherwise the children. */
export function LoadState({
  loading,
  error,
  empty,
  emptyText,
  children,
}: {
  loading: boolean;
  error: string;
  empty?: boolean;
  emptyText?: string;
  children: ReactNode;
}) {
  if (error) return <ErrorNote text={error} />;
  if (loading && empty !== false) return <div className="bkMuted">Loading…</div>;
  if (empty) return <div className="bkMuted">{emptyText ?? "Nothing here yet."}</div>;
  return <>{children}</>;
}

export function ErrorNote({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div role="alert" className="acctWarn">
      {text}
    </div>
  );
}

export function Card({ title, flow, children }: { title: ReactNode; flow?: string; children: ReactNode }) {
  return (
    <section className="card">
      <div className="acctHead">
        <b>{title}</b>
        {flow ? <span className="fc">{flow}</span> : null}
      </div>
      {children}
    </section>
  );
}

export function StatusPill({ status }: { status: string }) {
  return <span className="acctStatus">{status.charAt(0).toUpperCase() + status.slice(1)}</span>;
}

export function AccountSelect({
  accounts,
  value,
  onChange,
  label = "Account",
}: {
  accounts: Account[];
  value: number | "";
  onChange: (id: number | "") => void;
  label?: string;
}) {
  return (
    <select
      className="in"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : "")}
    >
      <option value="">Pick an account…</option>
      {accounts
        .filter((account) => account.active)
        .map((account) => (
          <option key={account.id} value={account.id}>
            {accountLabel(account)}
          </option>
        ))}
    </select>
  );
}
