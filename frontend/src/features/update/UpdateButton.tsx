// The one "Update CARDLOT" button (#257), used on the "newer version" note and in Settings. It asks once, then the server
// checks, and a separate program closes CARDLOT, updates it and opens it again.

import { useState } from "react";
import { useAction } from "../bookkeeping/useLoad";
import { startUpdate } from "./updateApi";
import { UpdatingScreen } from "./UpdatingScreen";
import "./update.css";

export function UpdateButton() {
  const [asking, setAsking] = useState(false);
  const [updating, setUpdating] = useState(false);
  const start = useAction();

  if (updating) return <UpdatingScreen />;
  return (
    <div className="update-button">
      <button className="btn" disabled={asking} onClick={() => setAsking(true)}>
        Update CARDLOT
      </button>
      <div className="set-about">
        Gets the newest version of CARDLOT. It saves a backup first, closes CARDLOT, updates it and opens it again. It
        takes a few minutes, and your cards and books stay as they are. If anything goes wrong, the version you have now
        comes back.
      </div>
      {asking ? (
        <div role="group" aria-label="Update now?">
          <div className="set-warning">
            Typing that isn&apos;t saved yet will be lost, and anyone else using CARDLOT on this PC is cut off until
            it&apos;s back. Don&apos;t update while an import is running.
          </div>
          <div className="set-row-buttons">
            <button
              className="btn"
              disabled={start.busy}
              onClick={() => start.run(startUpdate, () => setUpdating(true))}
            >
              {start.busy ? "Checking…" : "Update now"}
            </button>
            <button
              className="btn2"
              disabled={start.busy}
              onClick={() => {
                setAsking(false);
                start.clearError();
              }}
            >
              Not now
            </button>
          </div>
        </div>
      ) : null}
      {start.error ? (
        <div className="set-warning" role="alert">
          {start.error}
        </div>
      ) : null}
    </div>
  );
}
