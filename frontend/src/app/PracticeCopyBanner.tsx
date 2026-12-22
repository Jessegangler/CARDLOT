import { useEffect, useState } from "react";
import { getJson, onceServerIsUp } from "../lib/apiClient";
import "./practiceCopyBanner.css";

const PRACTICE_TITLE = "Practice copy · CARDLOT";

/**
 * Says "Practice copy" on every page and on the browser tab, so nobody mistakes the practice copy for the real books.
 * The server decides (CARDLOT_PRACTICE_COPY), because the server is what holds the books.
 */
export function PracticeCopyBanner() {
  const [isPracticeCopy, setIsPracticeCopy] = useState(false);

  useEffect(() => {
    onceServerIsUp(() => getJson<{ practice_copy: boolean }>("/api/health")).then(
      (health) => setIsPracticeCopy(health.practice_copy),
      (error) => console.error("Could not ask the server if this is the practice copy.", error),
    );
  }, []);

  useEffect(() => {
    if (isPracticeCopy) document.title = PRACTICE_TITLE;
  }, [isPracticeCopy]);

  if (!isPracticeCopy) return null;
  return (
    <div className="practiceCopyBanner" role="note">
      <b>Practice copy</b> Not the real books. Nothing here changes them.
    </div>
  );
}
