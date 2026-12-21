/** Small building blocks shared by the bookkeeping screens. */

import { useEffect, type ReactNode } from "react";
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
  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  return (
    <div className="bkOverlay">
      <div className="bkModal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="bkModalHead">
          <h2>{title}</h2>
          <button className="bkModalClose" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="bkModalBody">{children}</div>
        <div className="bkModalFoot">{footer}</div>
      </div>
    </div>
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
