// One list in the filter panel, such as Player: a button that opens a list to tick, with a box to type in when it is
// long. Any of the ticked values may match.

import { useState } from "react";
import { useClickAway } from "../../../lib/useClickAway";
import { NOT_FILLED_IN } from "./cardTableLogic";

const TYPE_TO_FIND_FROM = 8;
const MOST_SHOWN = 100;

interface FilterPickerProps {
  label: string;
  choices: string[];
  picked: string[];
  /** A choice as people read it. */
  words?: (choice: string) => string;
  change: (picked: string[]) => void;
}

export function FilterPicker({ label, choices, picked, words = (choice) => choice, change }: FilterPickerProps) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const parts = useClickAway(open, () => setOpen(false));
  // A picked value stays on the list when no card has it any more, so it can be taken off.
  const all = [...new Set([...picked, ...choices])];
  const matching = all.filter((choice) =>
    (words(choice) || NOT_FILLED_IN).toLowerCase().includes(typed.trim().toLowerCase()),
  );
  const summary = picked.length === 1 ? words(picked[0]) || NOT_FILLED_IN : `${picked.length} picked`;
  return (
    <div className="inv-picker" ref={parts}>
      <button
        className={picked.length ? "inv-picker-button on" : "inv-picker-button"}
        aria-expanded={open}
        aria-label={`${label}: ${picked.length ? summary : "any"}`}
        onClick={() => setOpen(!open)}
      >
        <span>{label}</span>
        {picked.length ? <b>{summary}</b> : null}
      </button>
      {open ? (
        <div className="inv-pop" role="group" aria-label={label}>
          {all.length >= TYPE_TO_FIND_FROM ? (
            <input
              className="in"
              autoFocus
              aria-label={`Find in ${label}`}
              placeholder="Type to find"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
            />
          ) : null}
          <div className="inv-pop-list">
            {matching.slice(0, MOST_SHOWN).map((choice) => (
              <label key={choice} className={choice ? "" : "blank"}>
                <input
                  type="checkbox"
                  checked={picked.includes(choice)}
                  onChange={() =>
                    change(picked.includes(choice) ? picked.filter((each) => each !== choice) : [...picked, choice])
                  }
                />
                {words(choice) || NOT_FILLED_IN}
              </label>
            ))}
            {matching.length === 0 ? <div className="lbl">Nothing here</div> : null}
            {matching.length > MOST_SHOWN ? <div className="lbl">Type to see the other matches</div> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
