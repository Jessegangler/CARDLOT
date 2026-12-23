// On every page (#257): "A newer version of CARDLOT is ready", with the button, and after an update how it went.

import { useState } from "react";
import { onceServerIsUp } from "../../lib/apiClient";
import { useLoad } from "../bookkeeping/useLoad";
import { loadVersion } from "../settings/versionApi";
import { loadUpdate, putAway } from "./updateApi";
import { UpdateButton } from "./UpdateButton";
import { UpdatingScreen } from "./UpdatingScreen";
import "./update.css";

export function UpdateNote({ canUpdate }: { canUpdate: boolean }) {
  // An update opens the website a moment before the server, so this waits for it.
  const last = useLoad(() => onceServerIsUp(loadUpdate)).data;
  const news = useLoad(loadVersion).data;
  const [read, setRead] = useState(false);
  const [later, setLater] = useState(false);

  if (last?.state === "starting" || last?.state === "running") return <UpdatingScreen />;
  if (last?.state === "done" && !read) {
    const putItAway = () => {
      setRead(true);
      // Not saved is harmless: the note only shows once more.
      putAway().catch(() => undefined);
    };
    return (
      <div className={last.updated ? "update-note" : "update-note update-note-failed"} role="status">
        <div className="update-message">{last.message}</div>
        <button className="btn2" onClick={putItAway}>
          OK
        </button>
      </div>
    );
  }
  if (!canUpdate || !news?.newer || later) return null;
  return (
    <div className="update-note" role="note">
      <details>
        <summary>A newer version of CARDLOT is ready</summary>
        <ul className="set-about">
          {news.changes.map((title) => (
            <li key={title}>{title}</li>
          ))}
        </ul>
        <UpdateButton />
      </details>
      <button className="btn2" onClick={() => setLater(true)}>
        Later
      </button>
    </div>
  );
}
