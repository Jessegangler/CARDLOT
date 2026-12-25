// Settings › Account and password (#146). The name is saved with PATCH /api/users/me. The password form calls
// POST /api/auth/change-password, which needs the current password and signs out your other sessions; it stays
// greyed out while sign-in is switched off for testing (signInOn, from /api/auth/me). Email summaries have nothing
// behind them yet.

import { useState } from "react";
import { ApiError, patchJson, postJson } from "../../lib/apiClient";
import { NotConnected } from "../../lib/NotConnected";
import { MIN_PASSWORD_LENGTH } from "../../lib/passwordRules";
import { EmailAddress } from "./EmailAddress";
import { SecondStep } from "./SecondStep";
import { SignedInPlaces } from "./SignedInPlaces";

interface Props {
  me: string;
  say: (text: string) => void;
  /** Tells the app the new name, so the top bar and greetings change at once. */
  renamed: (name: string) => void;
  /** From /api/auth/me: the password form opens when sign-in is on. */
  signInOn: boolean;
}

export function AccountTab({ me, say, renamed, signInOn }: Props) {
  const [name, setName] = useState(me);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState("");
  const [fresh, setFresh] = useState("");
  const [again, setAgain] = useState("");
  const [passwordChanges, setPasswordChanges] = useState(0);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const saveName = async () => {
    setSaving(true);
    setError(null);
    try {
      const user = await patchJson<{ display_name: string }>("/api/users/me", { display_name: name });
      setName(user.display_name);
      renamed(user.display_name);
      say("Name saved.");
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    }
    setSaving(false);
  };

  const changePassword = async () => {
    setPasswordError(null);
    if (fresh !== again) {
      setPasswordError("The two new passwords don't match.");
      return;
    }
    try {
      await postJson("/api/auth/change-password", { current_password: current, new_password: fresh });
      setCurrent("");
      setFresh("");
      setAgain("");
      setPasswordChanges((count) => count + 1);
      say("Password changed. Your other sessions are signed out.");
    } catch (problem) {
      setPasswordError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    }
  };

  return (
    <section className="card set-card">
      <div className="set-fields">
        <label>
          <span className="lbl">Name shown in the app</span>
          <input className="in" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
      </div>
      {error ? (
        <div role="alert" className="set-error">
          {error}
        </div>
      ) : null}
      <div>
        <button className="btn" disabled={saving || name.trim() === me} onClick={saveName}>
          {saving ? "Saving…" : "Save name"}
        </button>
      </div>

      <div className="set-row">
        <div>
          <b>Password</b>
          <div className="set-about">
            {signInOn
              ? "A few words in a row is easy to remember. Changing it signs you out everywhere else."
              : "Sign-in is switched off while we test. Passwords come back with it."}
          </div>
        </div>
      </div>
      {signInOn ? (
        <>
          <div className="set-fields">
            <label>
              <span className="lbl">Current password</span>
              <input
                className="in"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </label>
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
          </div>
          {passwordError ? (
            <div role="alert" className="set-error">
              {passwordError}
            </div>
          ) : null}
          <div>
            <button className="btn2" disabled={!current || fresh.length < MIN_PASSWORD_LENGTH} onClick={changePassword}>
              Change password
            </button>
          </div>
          <SecondStep say={say} />
          <EmailAddress say={say} />
          {/* A new password ends the other sessions, so the list is read again. */}
          <SignedInPlaces key={passwordChanges} say={say} />
        </>
      ) : (
        <div>
          <button className="btn2" disabled>
            Change password
          </button>
        </div>
      )}

      <div className="set-row">
        <div>
          <b>Email summaries</b>
        </div>
      </div>
      <NotConnected
        kind="build"
        what="A daily or weekly email of what you missed will be set here."
        needs="an email service"
        plan={364}
      />

      <div className="set-row">
        <div>
          <b>Theme</b>
          <div className="set-about">Pick it from the waffle menu or your account menu.</div>
        </div>
      </div>
    </section>
  );
}
