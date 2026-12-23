// A text box that drops down the best matches while someone types. Clicking one, or the arrow keys and Enter, picks it.
// What is suggested, and what picking does, is up to the box built on it: CardSearchBox, NameBox, TitleBox
// and PlayerBox.

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useLoad } from "../../bookkeeping/useLoad";
import { peekRow, type PeekCard } from "../cards/CardPeek";
import "../inventory.css";

/** How long typing has to pause before asking the server, so a fast typist doesn't send a request per letter. */
const TYPING_PAUSE_MS = 150;
const NONE_HIGHLIGHTED = -1;
const LIST_GAP_PX = 4;
const LIST_MIN_WIDTH_PX = 280;
/** With less room than this under the box, the list goes above it if there is more room there. */
const LIST_COMFORTABLE_HEIGHT_PX = 200;

export interface Suggestion {
  /** The text shown. Typed letters are matched against it. */
  title: string;
  /** Smaller text on the right, e.g. "2 cards". */
  note: string;
  /** Set for a card: its picture shows under the mouse. */
  peek?: PeekCard;
  /** What typed words are matched against, when that is more than the title. */
  matchText?: string;
  /** Shown before the title, e.g. a card's front. */
  picture?: ReactNode;
}

export interface SuggestBoxProps<T extends Suggestion> {
  value: string;
  onType: (text: string) => void;
  onPick: (suggestion: T) => void;
  /** Asks for the best matches, best first. Not called while the box is empty. */
  load: (text: string) => Promise<T[]>;
  /** Changes when `load` would answer differently for the same text. */
  loadKey?: string;
  /** The best match starts highlighted, so Enter picks it. */
  firstHighlighted?: boolean;
  /** Enter without a highlighted suggestion. */
  onEnter?: () => void;
  /** What the list holds, for screen readers. */
  listLabel: string;
  /** Shown above the box. Without it, give `ariaLabel`. */
  label?: string;
  ariaLabel?: string;
  placeholder?: string;
  maxLength?: number;
  className?: string;
  inputStyle?: CSSProperties;
}

function useAfterPause(text: string): string {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}

export function SuggestBox<T extends Suggestion>(props: SuggestBoxProps<T>) {
  const { value, onType, onPick, load, loadKey = "", onEnter, listLabel, label, ariaLabel, placeholder } = props;
  const [open, setOpen] = useState(false);
  const noneMoved = props.firstHighlighted ? 0 : NONE_HIGHLIGHTED;
  const [highlighted, setHighlighted] = useState(noneMoved);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const optionId = (index: number) => `${listId}-${index}`;

  // Only what is typed is looked up: a box that opens already filled in, or is filled by a pick, asks for nothing.
  const text = useAfterPause(open ? value.trim() : "");
  const loaded = useLoad(() => (text ? load(text) : Promise.resolve([])), JSON.stringify([text, loadKey]));
  // The last answer stays up while the next one loads, but not once it no longer fits what is typed.
  const typedLower = value.trim().toLowerCase();
  const suggestions = typedLower
    ? (loaded.data ?? []).filter(({ title, matchText = title }) => hasEveryWord(matchText, typedLower))
    : [];
  const showing = open && suggestions.length > 0;

  const close = () => {
    setOpen(false);
    setHighlighted(noneMoved);
  };
  const pick = (suggestion: T) => {
    close();
    onPick(suggestion);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      const chosen = showing ? suggestions[highlighted] : undefined;
      if (chosen) return pick(chosen);
      close();
      onEnter?.();
    } else if (e.key === "Escape") {
      // Only the list closes, not the window the box is in.
      if (showing) e.preventDefault();
      close();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      if (!showing) return;
      const last = suggestions.length - 1;
      if (e.key === "ArrowDown") setHighlighted(highlighted >= last ? 0 : highlighted + 1);
      else setHighlighted(highlighted <= 0 ? last : highlighted - 1);
    }
  };

  const input = (
    <input
      ref={inputRef}
      className="in"
      style={props.inputStyle}
      role="combobox"
      aria-label={ariaLabel}
      aria-autocomplete="list"
      aria-expanded={showing}
      aria-controls={listId}
      aria-activedescendant={showing && suggestions[highlighted] ? optionId(highlighted) : undefined}
      autoComplete="off"
      value={value}
      onChange={(e) => {
        onType(e.target.value);
        setOpen(true);
        setHighlighted(noneMoved);
      }}
      onKeyDown={onKeyDown}
      onBlur={close}
      placeholder={placeholder}
      maxLength={props.maxLength}
    />
  );

  return (
    <div className={props.className}>
      {label ? (
        <label>
          <span className="lbl">{label}</span>
          {input}
        </label>
      ) : (
        input
      )}
      {showing ? (
        <SuggestionList id={listId} label={listLabel} under={inputRef}>
          {suggestions.map((suggestion, index) => (
            <li
              key={`${suggestion.title}-${suggestion.note}`}
              id={optionId(index)}
              role="option"
              aria-selected={index === highlighted}
              className={index === highlighted ? "card-suggestion on" : "card-suggestion"}
              // Keeps the focus in the box, so the list is still there when the click lands.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(suggestion)}
              {...(suggestion.peek ? peekRow(suggestion.peek) : {})}
            >
              {suggestion.picture}
              <MatchInBold title={suggestion.title} match={typedLower} />
              <span className="card-suggestion-count">{suggestion.note}</span>
            </li>
          ))}
        </SuggestionList>
      ) : null}
      {open && loaded.error ? (
        <div role="alert" className="purchase-error">
          {loaded.error}
        </div>
      ) : null}
    </div>
  );
}

interface SuggestionListProps {
  id: string;
  label: string;
  under: RefObject<HTMLInputElement | null>;
  children: ReactNode;
}

/** The list itself. It is a popover, so a scrolling table or window it sits in can't cut it off. */
function SuggestionList({ id, label, under, children }: SuggestionListProps) {
  const listRef = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    const place = () => {
      if (list && under.current) Object.assign(list.style, placeBy(under.current.getBoundingClientRect()));
    };
    place();
    // Older browsers have no popovers. The list still shows there, but a scrolling table can cut it off.
    if (list && "showPopover" in list) {
      list.popover = "manual";
      list.showPopover();
    }
    // Capture, because the box may be inside something that scrolls on its own.
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [under]);

  return (
    <ul ref={listRef} id={id} role="listbox" aria-label={label} className="card-suggestions">
      {children}
    </ul>
  );
}

function placeBy(box: DOMRect): Partial<CSSStyleDeclaration> {
  const width = Math.min(Math.max(box.width, LIST_MIN_WIDTH_PX), window.innerWidth - 2 * LIST_GAP_PX);
  const left = Math.max(LIST_GAP_PX, Math.min(box.left, window.innerWidth - width - LIST_GAP_PX));
  const roomBelow = window.innerHeight - box.bottom - 2 * LIST_GAP_PX;
  const roomAbove = box.top - 2 * LIST_GAP_PX;
  const above = roomBelow < LIST_COMFORTABLE_HEIGHT_PX && roomAbove > roomBelow;
  return {
    left: `${left}px`,
    width: `${width}px`,
    top: above ? "auto" : `${box.bottom + LIST_GAP_PX}px`,
    bottom: above ? `${window.innerHeight - box.top + LIST_GAP_PX}px` : "auto",
    maxHeight: `${above ? roomAbove : roomBelow}px`,
  };
}

/** As the server searches: each word may be anywhere. */
function hasEveryWord(text: string, typedLower: string): boolean {
  const lower = text.toLowerCase();
  return typedLower.split(/\s+/).every((word) => lower.includes(word));
}

/** The title with the typed letters in bold: at the start of a word if they are there, as the server ranks it. */
function MatchInBold({ title, match }: { title: string; match: string }) {
  const lower = title.toLowerCase();
  const atWordStart = ` ${lower}`.indexOf(` ${match}`);
  const start = atWordStart >= 0 ? atWordStart : lower.indexOf(match);
  if (start < 0) return <span>{title}</span>;
  const end = start + match.length;
  return (
    <span>
      {title.slice(0, start)}
      <b>{title.slice(start, end)}</b>
      {title.slice(end)}
    </span>
  );
}
