// One sticky note on a cork board (the desktop). Its owner clicks an empty spot on their board to write one, says who it
// is for, and drags it: onto that person's board, their own to-do list or the trash can. Pressing a note opens it, with
// a button for each of those. The rules are in viewModel.js.

import { useEffect, useRef } from "react";
import { css } from "../../lib/css";
import type { Item } from "../../app/types";
import { keepWriting } from "./keepWriting";
import { NoteActions, NoteFor, NoteSubject } from "./NoteActions";

export function StickyNote({ note }: { note: Item }) {
  const root = useRef<HTMLDivElement>(null);
  const isActive = Boolean(note.isActive);
  const wasActive = useRef(isActive);

  useEffect(() => {
    if (isActive) {
      if (!note.editing) root.current?.querySelector<HTMLElement>(".noteActions button")?.focus();
    } else if (wasActive.current && document.activeElement === document.body) {
      root.current?.querySelector<HTMLElement>(".noteText")?.focus({ preventScroll: true });
    }
    wasActive.current = isActive;
  }, [isActive, note.editing]);

  return (
    <div
      ref={root}
      className={`sticky ${note.cls}`}
      data-note={note.id}
      onPointerDown={note.down}
      // Writing is done once the note is left, not when going from its text to one of its buttons.
      onBlur={(event) => {
        if (isActive && !event.currentTarget.contains(event.relatedTarget)) note.close();
      }}
      onKeyDown={(event) => {
        if (isActive && event.key === "Escape") note.close();
      }}
      style={css(note.style)}
    >
      {note.subject && !note.editing ? <div className="noteSubject">{note.subject}</div> : null}
      {note.editing ? (
        <>
          <NoteFor note={note} />
          <NoteSubject note={note} />
          <textarea
            autoFocus
            value={note.text}
            onChange={note.setText}
            placeholder="Write a note…"
            aria-label="Note text"
          />
        </>
      ) : note.isMine && !isActive ? (
        // The mouse and a finger press the note itself, which can also be dragged. This click is the keyboard's.
        <button className="noteText" onClick={(event) => event.detail === 0 && note.openIt()}>
          {note.text}
        </button>
      ) : (
        <div className="noteText">{note.text}</div>
      )}
      {isActive ? (
        <NoteActions note={note} close={note.close} />
      ) : note.giveTo ? (
        <button className="noteButton noteGive" onMouseDown={keepWriting} onClick={note.give}>
          Give to {note.giveTo}
        </button>
      ) : null}
      <div className="noteFrom">{note.byline}</div>
    </div>
  );
}
