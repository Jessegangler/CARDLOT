// The card table's search box. While someone types, the best matching card titles drop down under it; picking one
// searches for that title. Enter without picking searches for what was typed, as the Search button does.

import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { useLoad } from "../../bookkeeping/useLoad";
import "../inventory.css";
import { loadTitleSuggestions, type CardStatus } from "./cardsApi";

/** How long typing has to pause before asking the server, so a fast typist doesn't send a request per letter. */
const TYPING_PAUSE_MS = 150;
const NONE_HIGHLIGHTED = -1;

interface CardSearchBoxProps {
  typed: string;
  /** The table's status filter: only titles the table would show are suggested. */
  statuses: CardStatus[];
  onType: (text: string) => void;
  onSearch: (text: string) => void;
}

function useAfterPause(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

export function CardSearchBox({ typed, statuses, onType, onSearch }: CardSearchBoxProps) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(NONE_HIGHLIGHTED);
  const listId = useId();
  const optionId = (index: number) => `${listId}-${index}`;

  const text = useAfterPause(typed.trim());
  const suggestions = useLoad(
    () => (text ? loadTitleSuggestions(text, statuses) : Promise.resolve([])),
    JSON.stringify([text, statuses]),
  );
  // The last answer stays up while the next one loads, but not once it no longer fits what is typed.
  const typedLower = typed.trim().toLowerCase();
  const titles = typedLower
    ? (suggestions.data ?? []).filter(({ title }) => title.toLowerCase().includes(typedLower))
    : [];
  const showing = open && titles.length > 0;

  const close = () => {
    setOpen(false);
    setHighlighted(NONE_HIGHLIGHTED);
  };
  const search = (wanted: string) => {
    close();
    onSearch(wanted);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      search(showing ? (titles[highlighted]?.title ?? typed) : typed);
    } else if (e.key === "Escape") {
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      if (!showing) return;
      const last = titles.length - 1;
      if (e.key === "ArrowDown") setHighlighted(highlighted >= last ? 0 : highlighted + 1);
      else setHighlighted(highlighted <= 0 ? last : highlighted - 1);
    }
  };

  return (
    <div className="card-table-search">
      <label>
        <span className="lbl">Search</span>
        <input
          className="in"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showing}
          aria-controls={listId}
          aria-activedescendant={showing && titles[highlighted] ? optionId(highlighted) : undefined}
          autoComplete="off"
          value={typed}
          onChange={(e) => {
            onType(e.target.value);
            setOpen(true);
            setHighlighted(NONE_HIGHLIGHTED);
          }}
          onKeyDown={onKeyDown}
          onBlur={close}
          placeholder="Title, player, set or serial #"
        />
      </label>
      {showing ? (
        <ul id={listId} role="listbox" aria-label="Matching cards" className="card-suggestions">
          {titles.map(({ title, cards }, index) => (
            <li
              key={title}
              id={optionId(index)}
              role="option"
              aria-selected={index === highlighted}
              className={index === highlighted ? "card-suggestion on" : "card-suggestion"}
              // Keeps the focus in the box, so the list is still there when the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => search(title)}
            >
              <MatchInBold title={title} match={typedLower} />
              <span className="card-suggestion-count">{cards === 1 ? "1 card" : `${cards} cards`}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {open && suggestions.error ? (
        <div role="alert" className="purchase-error">
          {suggestions.error}
        </div>
      ) : null}
    </div>
  );
}

/** The title with the typed letters in bold: at the start of a word if they are there, as the server ranks it. */
function MatchInBold({ title, match }: { title: string; match: string }) {
  const lower = title.toLowerCase();
  const atWordStart = ` ${lower}`.indexOf(` ${match}`);
  const start = atWordStart >= 0 ? atWordStart : lower.indexOf(match);
  const end = start + match.length;
  return (
    <span>
      {title.slice(0, start)}
      <b>{title.slice(start, end)}</b>
      {title.slice(end)}
    </span>
  );
}
