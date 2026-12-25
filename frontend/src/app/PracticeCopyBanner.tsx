import { useEffect } from "react";
import { usePracticeCopy } from "../lib/usePracticeCopy";
import "./practiceCopyBanner.css";

const PRACTICE_TITLE = "Practice copy · CARDLOT";

/** Says "Practice copy" on every page and on the browser tab, so nobody mistakes it for the real books. */
export function PracticeCopyBanner() {
  const isPracticeCopy = usePracticeCopy();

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
