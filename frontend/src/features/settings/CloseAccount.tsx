// Settings › Backups, "Close the account" (#587): only on a server that holds several businesses. It says what happens
// and when before it asks for the password. After it the page loads again, so every part of it knows.

import { useState } from "react";
import { CLOSING, loadClosing, longDay, type AccountClosing } from "../../lib/accountClosing";
import { deleteJson, postJson } from "../../lib/apiClient";
import { useAction, useLoad } from "../bookkeeping/useLoad";

const loadAgain = () => window.location.reload();

export function CloseAccount() {
  const { data, error } = useLoad(loadClosing);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const action = useAction();

  if (!data && !error) return null; // on a PC
  const close = () => action.run(() => postJson<AccountClosing>(CLOSING, { current_password: password }), loadAgain);
  const keep = () => action.run(() => deleteJson<AccountClosing>(CLOSING), loadAgain);
  return (
    <section className="card set-card set-everything">
      <div>
        <b>Close the account</b>
        {data?.delete_on ? (
          <div className="set-about">
            Everything of this business is deleted on {longDay(data.delete_on)}, with its backups. The last copy of the
            logins is gone on {longDay(data.backups_gone_on ?? data.delete_on)}. Until then you can look at everything
            and download it.
          </div>
        ) : (
          <div className="set-about">
            For when you stop using CARDLOT. First make your file with &quot;Download everything&quot;, above.
          </div>
        )}
      </div>
      {data?.delete_on ? (
        <div>
          <button className="btn" disabled={action.busy} onClick={keep}>
            {action.busy ? "One moment…" : "Keep the account"}
          </button>
          <div className="set-about">Then connect eBay and the bank again under Settings › Connections.</div>
        </div>
      ) : asking ? (
        <form
          className="set-place-typed"
          onSubmit={(event) => {
            event.preventDefault();
            close();
          }}
        >
          <ul className="set-about">
            <li>
              <b>Now:</b> CARDLOT&apos;s access to your bank and to eBay ends. What is listed on eBay stays there.
              Whatnot has no connection to cut.
            </li>
            <li>
              <b>For 30 days:</b> everyone can still look and download, but nobody can change anything. An owner can
              keep the account.
            </li>
            <li>
              <b>After that:</b> your cards, books, photos, papers and backups are deleted. The last copy of the logins
              goes 14 days later. This can&apos;t be undone.
            </li>
            <li>
              <b>What we keep:</b> that an account was closed and when, without your name, and our own invoices to you,
              because tax law asks for them.
            </li>
          </ul>
          <label className="set-place-typed">
            <span className="lbl">Your password</span>
            <input
              className="in"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <div className="set-row-buttons">
            <button className="btn" disabled={action.busy || !password}>
              {action.busy ? "Closing…" : "Close the account"}
            </button>
            <button type="button" className="btn2" disabled={action.busy} onClick={() => setAsking(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button className="btn2" disabled={!data} onClick={() => setAsking(true)}>
          Close the account…
        </button>
      )}
      {[error, action.error].filter(Boolean).map((text) => (
        <div key={text} className="set-warning" role="alert">
          {text}
        </div>
      ))}
    </section>
  );
}
