// The search bar in the top bar (#148): finds cards, sales, payouts, entries, receipts and pages from anywhere.
// Ctrl+K (Cmd+K) or "/" opens it. It waits a moment after typing, and an answer that arrives late is dropped.
// Arrows move, Enter opens, Escape closes.

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { peekRow } from "../inventory/cards/CardPeek";
import { mayFollow } from "../../lib/access";
import { can } from "../../lib/whoIsIn";
import { getJson } from "../../lib/apiClient";
import { useClickAway } from "../../lib/useClickAway";
import {
  matchingPages,
  opensSearch,
  PAGES,
  rowsInOrder,
  shownGroups,
  type Found,
  type PageLink,
  type Row,
  type SearchAnswer,
} from "./searchLogic";
import "./search.css";

const IN_BOOKS = new Set(["payout", "entry", "receipt"]);
/** How long to wait after the last key before asking the server. */
const TYPING_PAUSE_MS = 200;

export interface SearchActions {
  openFound: (found: Found) => void;
  openPage: (link: PageLink) => void;
  /** Inventory's card table with this search filled in. */
  allCards: (text: string) => void;
}

export function GlobalSearch({ openFound, openPage, allCards }: SearchActions) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  // The last answer, and the text it was for: still searching while it is for other text.
  const [result, setResult] = useState<{ query: string; answer: SearchAnswer | null; error: string }>({
    query: "",
    answer: null,
    error: "",
  });
  const [cursor, setCursor] = useState(0);
  const latest = useRef(0);
  const box = useRef<HTMLInputElement>(null);
  const close = () => setOpen(false);
  const panel = useClickAway(open, close);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!opensSearch(event)) return;
      event.preventDefault();
      setOpen(true);
      box.current?.focus();
      box.current?.select();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const text = typed.trim().split(/\s+/).join(" ");
  useEffect(() => {
    const request = ++latest.current;
    if (!text) return;
    const timer = setTimeout(() => {
      getJson<SearchAnswer>(`/api/search?q=${encodeURIComponent(text)}`).then(
        (found) => {
          if (request !== latest.current) return; // a newer search has started
          setResult({ query: text, answer: found, error: "" });
        },
        (reason: unknown) => {
          if (request !== latest.current) return;
          const error = reason instanceof Error ? reason.message : "Search didn't work. Try again.";
          setResult({ query: text, answer: null, error });
        },
      );
    }, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const pages = matchingPages(
    text,
    PAGES.filter((page) => mayFollow(page.link)),
  );
  const current = text && result.query === text ? result : null;
  const searching = !!text && current === null;
  const error = current?.error ?? "";
  const answer = current?.answer ?? null;
  // These open in Bookkeeping, so someone without it doesn't get them.
  const shownAnswer =
    answer && !can("see_books")
      ? { ...answer, groups: answer.groups.filter(({ kind }) => !IN_BOOKS.has(kind)) }
      : answer;
  const groups = shownGroups(text, shownAnswer, pages);
  const rows = rowsInOrder(groups);
  const at = Math.min(cursor, Math.max(0, rows.length - 1));

  const choose = (row: Row) => {
    close();
    setTyped("");
    box.current?.blur();
    if (row.kind === "page") openPage(row.page.link);
    else if (row.kind === "found") openFound(row.found);
    else allCards(text);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown") setCursor(Math.min(rows.length - 1, at + 1));
    else if (event.key === "ArrowUp") setCursor(Math.max(0, at - 1));
    else if (event.key === "Enter" && rows[at]) choose(rows[at]);
    else if (event.key === "Escape") {
      close();
      box.current?.blur();
    } else return;
    event.preventDefault();
  };

  const nothing = text && !searching && !error && shownAnswer && rows.length === 0;
  // Each group's first row number, so the rows count on from one group to the next.
  const starts = groups.map((_, g) => groups.slice(0, g).reduce((sum, group) => sum + group.rows.length, 0));
  return (
    <div className={open ? "gs gs-open" : "gs"} ref={panel}>
      <label className="gs-box">
        <span className="gs-icon" aria-hidden="true">
          ⌕
        </span>
        <input
          ref={box}
          type="search"
          placeholder="Search cards, sales, entries…"
          aria-label="Search everything"
          aria-expanded={open && !!text}
          aria-controls="gs-results"
          aria-activedescendant={open && rows.length ? `gs-row-${at}` : undefined}
          role="combobox"
          value={typed}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setTyped(e.target.value);
            setCursor(0);
            setOpen(true);
          }}
          onKeyDown={onKey}
        />
        <kbd className="gs-key">Ctrl K</kbd>
      </label>
      {open && text ? (
        <div className="card gs-panel" id="gs-results" role="listbox" aria-label="Search results">
          {error ? <div className="gs-note">{error}</div> : null}
          {nothing ? <div className="gs-note">Nothing found for “{text}”.</div> : null}
          {!shownAnswer && searching ? <div className="gs-note">Searching…</div> : null}
          {groups.map((group, g) => (
            <div key={group.key} className="gs-group" role="group" aria-label={group.title}>
              <div className="lbl gs-group-title">{group.title}</div>
              {group.rows.map((row, r) => {
                const mine = starts[g] + r;
                return (
                  <div
                    key={mine}
                    id={`gs-row-${mine}`}
                    role="option"
                    aria-selected={mine === at}
                    className={mine === at ? "gs-row on" : "gs-row"}
                    onMouseEnter={() => setCursor(mine)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(row)}
                    {...(row.kind === "found" && row.found.card_id !== null
                      ? peekRow({ title: row.found.title, cardId: row.found.card_id })
                      : {})}
                  >
                    <RowText row={row} />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function RowText({ row }: { row: Row }) {
  if (row.kind === "page") {
    return (
      <>
        <b>{row.page.title}</b>
        <span>{row.page.where}</span>
      </>
    );
  }
  if (row.kind === "all-cards") return <b>See all {row.total.toLocaleString("en-US")} cards →</b>;
  return (
    <>
      <b>{row.found.title}</b>
      <span>{row.found.detail}</span>
    </>
  );
}
