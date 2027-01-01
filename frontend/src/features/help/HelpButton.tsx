import { useEffect, useState } from "react";
import { HELP_EVENT } from "../../lib/goTo";
import { HelpWindow } from "./HelpWindow";
import "./help.css";

/** The question mark in the top bar, so it is on every page. */
export function HelpButton() {
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  useEffect(() => {
    const open = () => setOpenedOn(window.location.hash);
    window.addEventListener(HELP_EVENT, open);
    return () => window.removeEventListener(HELP_EVENT, open);
  }, []);
  return (
    <>
      <button
        className="nb help-button"
        aria-label="Help"
        title="Help"
        onClick={() => setOpenedOn(window.location.hash)}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M9 9.2a3 3 0 1 1 4.2 2.9c-.8.4-1.2 1-1.2 1.9M12 17.5v.01" />
        </svg>
      </button>
      {openedOn === null ? null : <HelpWindow address={openedOn} onClose={() => setOpenedOn(null)} />}
    </>
  );
}
