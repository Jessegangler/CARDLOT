// "Type your password again", before something risky (#438). It opens by itself when the server asks for it
// (lib/apiClient.ts), over whatever is on the screen, and that then goes on where it was.

import { useEffect, useState, type FormEvent } from "react";
import { ApiError, onPasswordNeeded, postJson } from "../lib/apiClient";
import { Overlay } from "../lib/Overlay";
import { useEscapeToClose } from "../lib/useEscape";

/** It can be asked from inside any window, and those of Bookkeeping lie over the others. */
const ABOVE_EVERY_WINDOW = 101;

type Answer = (typed: boolean) => void;

export function PasswordAgain() {
  const [answer, setAnswer] = useState<Answer | null>(null);
  useEffect(() => {
    onPasswordNeeded(() => new Promise<boolean>((resolve) => setAnswer(() => resolve)));
    return () => onPasswordNeeded(null);
  }, []);
  if (!answer) return null;
  return (
    <div style={{ position: "relative", zIndex: ABOVE_EVERY_WINDOW }}>
      <Question
        done={(typed) => {
          setAnswer(null);
          answer(typed);
        }}
      />
    </div>
  );
}

function Question({ done }: { done: Answer }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEscapeToClose(() => done(false));

  const check = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await postJson("/api/auth/password-again", { current_password: password });
      done(true);
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  };

  return (
    <Overlay label="Type your password again">
      <form className="card" onSubmit={check} style={{ display: "grid", gap: "14px", width: "min(100%, 420px)" }}>
        <h2 className="h2">Type your password again</h2>
        <div style={{ fontSize: "14px" }}>
          To be sure it&apos;s you, and not someone at a computer you left open. It counts for ten minutes.
        </div>
        <label>
          <span className="lbl">Your password</span>
          <input
            className="in"
            type="password"
            autoComplete="current-password"
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error ? (
          <div role="alert" style={{ color: "#d7263d", fontSize: "14px" }}>
            {error}
          </div>
        ) : null}
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
          <button className="btn" type="submit" disabled={busy || !password}>
            Go on
          </button>
          <button className="btn2" type="button" onClick={() => done(false)}>
            Cancel
          </button>
        </div>
      </form>
    </Overlay>
  );
}
