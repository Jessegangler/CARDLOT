/** Small building blocks shared by the bookkeeping screens. */

import type { ReactNode } from "react";
import { Overlay } from "../../lib/Overlay";
import { useEscape } from "../../lib/useEscape";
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

export function Card({ title, aside, children }: { title: ReactNode; aside?: string; children: ReactNode }) {
  return (
    <section className="card">
      <div className="acctHead">
        <b>{title}</b>
        {aside ? <span className="fc">{aside}</span> : null}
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

/** A dialog over the screen, closed by its own buttons or Escape. `footer` holds the action buttons. */
export function Modal({
  title,
  onClose,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  useEscape(true, onClose);

  return (
    <Overlay className="bkOverlay" label={title}>
      <div className="bkModal">
        <div className="bkModalHead">
          <h2>{title}</h2>
          <button className="bkModalClose" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="bkModalBody">{children}</div>
        <div className="bkModalFoot">{footer}</div>
      </div>
    </Overlay>
  );
}

/** A labelled form field: the label above, the input below, as in Xero's forms. */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="bkField">
      <span className="bkFieldLabel">{label}</span>
      {children}
      {hint ? <span className="bkMuted">{hint}</span> : null}
    </label>
  );
}
