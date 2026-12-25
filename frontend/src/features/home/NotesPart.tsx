// The sticky notes of one person's board on a phone or tablet: in a row, whole and never on top of each other. The open
// one gets the full width. Your own has a button to write one and a small place to throw one away.

import { useEffect, useRef } from "react";
import { RecapNotes } from "../performance/recap/RecapNotes";
import { ClaimNotes } from "./ClaimNotes";
import { keepWriting } from "./keepWriting";
import { NoteCard } from "./NoteCard";
import { NoteEditor } from "./NoteEditor";
import { ThrownNote } from "./ThrownNote";
import type { BoardProps } from "./TodoCard";
import "./home.css";

export function NotesPart({ member, recaps, lost, openRecap }: Omit<BoardProps, "shows">) {
  const writeButton = useRef<HTMLButtonElement>(null);
  const active = member.notes.find((note) => note.isActive);
  const closed = member.notes.filter((note) => note !== active);
  const isOpen = Boolean(active);
  const wasOpen = useRef(isOpen);
  useEffect(() => {
    const isClosing = wasOpen.current && !isOpen;
    wasOpen.current = isOpen;
    if (!isClosing) return;
    // Later, so what the note became (a to-do's form, or Undo) has the keyboard first.
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body) writeButton.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [isOpen]);
  return (
    <div className="person-notes" data-board={member.id}>
      <div className="notes-head">
        <h2 className="lbl">
          {member.isYou ? "My sticky notes" : `Sticky notes for ${member.name}`}
          {member.notes.length ? ` · ${member.notes.length}` : ""}
        </h2>
        {member.canWrite ? (
          <>
            <button ref={writeButton} className="notes-write" onClick={member.writeNote}>
              + Note
            </button>
            {member.notes.length ? (
              <button
                className="notes-trash"
                data-trash
                aria-label={active ? "Throw away the open note" : "Trash for sticky notes"}
                onMouseDown={keepWriting}
                onClick={active ? active.throwAway : member.sayHowToToss}
              >
                <TrashIcon />
              </button>
            ) : null}
          </>
        ) : null}
      </div>
      {member.bringBack ? <ThrownNote bringBack={member.bringBack} /> : null}
      {active ? <NoteEditor note={active} /> : null}
      <div className="note-row">
        {closed.map((note) => (
          <NoteCard key={note.id} note={note} />
        ))}
        {/* A claim or a recap opens only for the person it is for, so nobody else's board spends room on it here. */}
        {member.canOpenRecap ? (
          <>
            <ClaimNotes lost={lost} person={member.id} canOpen />
            <RecapNotes recaps={recaps} person={member.id} canOpen open={(period) => openRecap(period, member.id)} />
          </>
        ) : null}
      </div>
    </div>
  );
}

/** The lid opens while a note is over it. */
function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <g className="notes-trash-lid">
        <path d="M4 6.5h16M9.5 6V4h5v2" />
      </g>
      <path d="M6 9l1 11h10l1-11M10 12v5M14 12v5" />
    </svg>
  );
}
