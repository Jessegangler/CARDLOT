// Under the sign-in form: ask for a link to pick a new password (#438).

import { useState, type FormEvent } from "react";
import { ApiError, postJson } from "../lib/apiClient";

export function ForgotPassword() {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/auth/forgot-password", { email });
      setAsked(true);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    }
    setBusy(false);
  };

  if (asked) {
    return (
      <div role="status" style={{ fontSize: "14px", textAlign: "center" }}>
        If that address belongs to a login here, a link is on its way. It works for an hour. Nothing there? Look in your
        spam folder, or ask whoever set CARDLOT up for a link.
      </div>
    );
  }
  if (!open) {
    return (
      <button className="btn2" type="button" onClick={() => setOpen(true)}>
        Forgot your password?
      </button>
    );
  }
  return (
    <form onSubmit={ask} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <label>
        <span className="lbl">The email address in your CARDLOT settings</span>
        <input
          className="in"
          type="email"
          autoComplete="email"
          autoFocus
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      {error ? (
        <div role="alert" style={{ color: "#d7263d", fontSize: "14px" }}>
          {error}
        </div>
      ) : null}
      <button className="btn2" type="submit" disabled={busy}>
        {busy ? "Sending…" : "Email me a link"}
      </button>
    </form>
  );
}
