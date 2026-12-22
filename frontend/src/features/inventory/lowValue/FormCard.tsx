// The frame the low-value forms share: a title, the fields, a problem from the server, and Save and Cancel.

import { useId, type ReactNode } from "react";

interface FormCardProps {
  title: string;
  saveLabel: string;
  canSave: boolean;
  busy: boolean;
  error: string;
  onSave: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function FormCard({ title, saveLabel, canSave, busy, error, onSave, onClose, children }: FormCardProps) {
  return (
    <section className="card">
      <div className="lbl">{title}</div>
      {children}
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
      <div className="purchase-actions">
        <button className="btn2" onClick={onClose}>
          Cancel
        </button>
        <button className="btn" disabled={!canSave || busy} onClick={onSave}>
          {busy ? "Saving…" : saveLabel}
        </button>
      </div>
    </section>
  );
}

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  /** Suggested while typing. */
  choices?: string[];
}

export function Field({ label, value, onChange, type = "text", placeholder, choices }: FieldProps) {
  const listId = useId();
  return (
    <label>
      <span className="lbl">{label}</span>
      <input
        className="in"
        type={type}
        value={value}
        placeholder={placeholder}
        list={choices ? listId : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {choices ? (
        <datalist id={listId}>
          {choices.map((choice) => (
            <option key={choice} value={choice} />
          ))}
        </datalist>
      ) : null}
    </label>
  );
}
