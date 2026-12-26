// Settings › Account: the address where the link for a forgotten password goes (#438).

import { useEffect, useState } from "react";
import { ApiError, getJson, putJson } from "../../lib/apiClient";

interface Saved {
  email: string;
  /** On a server with several businesses it changes once they open the link that went here. */
  sent_to?: string;
}

export function EmailAddress({ say }: { say: (text: string) => void }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const show = (answer: { email: string }) => {
    setSaved(answer.email);
    setEmail(answer.email);
  };
  const explain = (problem: unknown) =>
    setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");

  useEffect(() => {
    getJson<{ email: string }>("/api/auth/email").then(show, explain);
  }, []);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const answer = await putJson<Saved>("/api/auth/email", { email, current_password: password });
      show(answer);
      setPassword("");
      say(answer.sent_to ? `Open the link we sent to ${answer.sent_to}. Then it changes.` : "Email address saved.");
    } catch (problem) {
      explain(problem);
    }
    setBusy(false);
  };

  return (
    <>
      <div className="set-row">
        <div>
          <b>Email address</b>
          <div className="set-about">
            If you forget your password, the link to pick a new one goes here. Check it for typing mistakes: whoever
            reads this mailbox can get into your CARDLOT.
          </div>
        </div>
      </div>
      <div className="set-fields">
        <label>
          <span className="lbl">Your email address</span>
          <input
            className="in"
            type="email"
            autoComplete="email"
            disabled={saved === null}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          <span className="lbl">Your password, to be sure it's you</span>
          <input
            className="in"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
      </div>
      {error ? (
        <div role="alert" className="set-error">
          {error}
        </div>
      ) : null}
      <div>
        <button
          className="btn2"
          disabled={busy || !password || saved === null || email.trim() === saved}
          onClick={save}
        >
          {busy ? "Saving…" : "Save email address"}
        </button>
      </div>
    </>
  );
}
