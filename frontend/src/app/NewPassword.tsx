// The page behind the link in the "forgot your password" email (#438).

import { useState, type FormEvent } from "react";
import { ApiError, postJson } from "../lib/apiClient";
import { MIN_PASSWORD_LENGTH } from "../lib/passwordRules";

interface Props {
  token: string;
  done: () => void;
  cancel: () => void;
}

export function NewPassword({ token, done, cancel }: Props) {
  const [fresh, setFresh] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (fresh !== again) {
      setError("The two new passwords don't match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/auth/new-password", { token, new_password: fresh });
      done();
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <label>
        <span className="lbl">New password ({MIN_PASSWORD_LENGTH} characters or more)</span>
        <input
          className="in"
          type="password"
          autoComplete="new-password"
          value={fresh}
          onChange={(e) => setFresh(e.target.value)}
        />
      </label>
      <label>
        <span className="lbl">New password again</span>
        <input
          className="in"
          type="password"
          autoComplete="new-password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
        />
      </label>
      <div style={{ fontSize: "12.5px", color: "var(--muted)" }}>
        A few words in a row is easy to remember. Changing it signs you out everywhere.
      </div>
      {error ? (
        <div role="alert" style={{ color: "#d7263d", fontSize: "14px" }}>
          {error}
        </div>
      ) : null}
      <button className="btn" type="submit" disabled={busy || fresh.length < MIN_PASSWORD_LENGTH}>
        {busy ? "Saving…" : "Save new password"}
      </button>
      <button className="btn2" type="button" onClick={cancel}>
        Back to sign in
      </button>
    </form>
  );
}
