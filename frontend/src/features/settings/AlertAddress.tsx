// Settings › Notification settings: where the emails go. Nothing is sent before someone types the code that went there,
// so a typing mistake never tells a stranger about the business (#364).

import { useState } from "react";
import { useAction } from "../bookkeeping/useLoad";
import type { AlertEmails } from "./alertEmailsApi";

interface AlertAddressProps {
  emails: AlertEmails;
  sendCode: () => Promise<{ sent_to: string }>;
  confirm: (code: string) => Promise<unknown>;
  confirmed: () => void;
}

export function AlertAddress({ emails, sendCode, confirm, confirmed }: AlertAddressProps) {
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const act = useAction();

  let about;
  if (!emails.can_send) {
    about = "No emails go out yet: CARDLOT's own mailbox isn't set up. You can already choose what you want.";
  } else if (!emails.address) {
    about = "Save your email address under Settings, Account first.";
  } else if (emails.confirmed) {
    about = `They go to ${emails.address}. Change it under Settings, Account.`;
  } else if (sentTo) {
    about = `Type the six digits we sent to ${sentTo}.`;
  } else {
    about = `They can go to ${emails.address}. We send a code there first, to be sure it's yours.`;
  }
  const needsCode = emails.can_send && emails.address !== "" && !emails.confirmed;
  const send = () =>
    act.run(async () => {
      setSentTo((await sendCode()).sent_to);
      setCode("");
    });

  return (
    <>
      <div className="set-row">
        <div>
          <b>Emails about urgent news</b>
          <div className="set-about">{about}</div>
        </div>
        {needsCode && (
          <button className="btn2" disabled={act.busy} onClick={send}>
            {sentTo ? "Send another code" : "Send me a code"}
          </button>
        )}
      </div>
      {needsCode && sentTo ? (
        <div className="set-fields">
          <label>
            <span className="lbl">Code</span>
            <input
              className="in"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <button
            className="btn"
            disabled={act.busy || code.trim() === ""}
            onClick={() => act.run(() => confirm(code), confirmed)}
          >
            Confirm
          </button>
        </div>
      ) : null}
      {act.error ? (
        <div role="alert" className="set-error">
          {act.error}
        </div>
      ) : null}
    </>
  );
}
