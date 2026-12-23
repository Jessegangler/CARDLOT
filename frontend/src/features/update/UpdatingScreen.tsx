// Covers the page while CARDLOT closes, updates and opens again (#257). The page itself stays loaded, so it can go on
// saying which step it is on, and it loads again by itself when CARDLOT is back.

import { useEffect, useState } from "react";
import { ApiError } from "../../lib/apiClient";
import { loadUpdate, stepWhileClosed, type UpdateProgress } from "./updateApi";
import "./update.css";

const LOOK_EVERY_MS = 2000;
/** Longer than any normal update: about 15 minutes of looking. */
const LOOKS_BEFORE_ASKING_FOR_HELP = 450;

const loadAgain = () => window.location.reload();

export function UpdatingScreen({ reload = loadAgain }: { reload?: () => void }) {
  const [step, setStep] = useState("Starting…");
  const [looks, setLooks] = useState(0);

  useEffect(() => {
    let open = true;
    const look = async () => {
      const now = (await stepWhileClosed()) ?? (await askCardlot());
      if (!open) return;
      if (now === "load again" || now?.state === "done") return reload();
      if (now?.step) setStep(now.step);
      setLooks((count) => count + 1);
    };
    const timer = setTimeout(() => void look(), LOOK_EVERY_MS);
    return () => {
      open = false;
      clearTimeout(timer);
    };
  }, [looks, reload]);

  return (
    <div className="update-screen" role="alertdialog" aria-label="Updating CARDLOT">
      <div className="card update-box">
        <h2 className="h2">Updating CARDLOT…</h2>
        <p role="status">{step}</p>
        <p className="set-about">It takes a few minutes. Leave this page open: it comes back by itself.</p>
        {looks > LOOKS_BEFORE_ASKING_FOR_HELP ? (
          <p className="set-warning">
            This is taking longer than it should. Close any CARDLOT windows and double-click start-cardlot in the
            scripts folder: if the update was cut off, the version from before comes back.
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** What CARDLOT itself says: how far the update is, or that this page has to load again (it ended, or someone else has
 * read how it ended, or this page is signed out). Not answering is normal here: CARDLOT is closed for a while. */
async function askCardlot(): Promise<UpdateProgress | "load again" | null> {
  try {
    return (await loadUpdate()) ?? "load again";
  } catch (problem) {
    return problem instanceof ApiError && problem.status === 401 ? "load again" : null;
  }
}
