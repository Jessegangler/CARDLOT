// The open sticky note on a phone or tablet: as wide as the board and part of the page, so nothing hangs at the bottom of
// the screen where the keyboard is. It scrolls itself into the room the keyboard leaves.

import { useEffect, useRef } from "react";
import type { Item } from "../../app/types";
import { NoteActions, NoteFor, NoteSubject } from "./NoteActions";
import "./home.css";
import { useFocusIfLost } from "./useFocusIfLost";

const EDGE = 8;

export function NoteEditor({ note }: { note: Item }) {
  const root = useRef<HTMLDivElement>(null);
  useAboveKeyboard(root);
  useFocusIfLost(root);
  return (
    <div
      ref={root}
      className="note-editor"
      role="group"
      aria-label={note.editing ? "Write a note" : `Note from ${note.fromName}`}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape") note.close();
      }}
    >
      {note.editing ? (
        <>
          {/* Saved when the keyboard goes away, but the note stays open: its buttons are what comes next. */}
          <textarea
            autoFocus
            value={note.text}
            onChange={note.setText}
            onBlur={note.save}
            placeholder="Write a note…"
            aria-label="Note text"
          />
          <NoteFor note={note} />
          <NoteSubject note={note} />
        </>
      ) : (
        <>
          {note.subject ? <div className="noteSubject">{note.subject}</div> : null}
          <div className="noteText">{note.text}</div>
          <div className="noteFrom">{`From ${note.fromName}`}</div>
        </>
      )}
      <NoteActions note={note} close={note.close} />
    </div>
  );
}

/** Keeps the whole note in the part of the screen the keyboard leaves free, when it opens and when the phone turns. */
function useAboveKeyboard(target: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const screen = window.visualViewport;
    if (!screen) return;
    const show = () => {
      const place = target.current?.getBoundingClientRect();
      if (!place) return;
      const top = place.top - screen.offsetTop - EDGE;
      const below = place.bottom + EDGE - screen.offsetTop - screen.height;
      if (top < 0) window.scrollBy(0, top);
      else if (below > 0) window.scrollBy(0, Math.min(below, top));
    };
    show();
    screen.addEventListener("resize", show);
    return () => screen.removeEventListener("resize", show);
  }, [target]);
}
