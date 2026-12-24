// One sticky note in the row of a phone or tablet. Pressing it opens it (NoteEditor.tsx). Only the grip drags, so a
// finger on the note still scrolls the page.

import type { Item } from "../../app/types";
import "./home.css";

export function NoteCard({ note }: { note: Item }) {
  const words = (
    <>
      {note.subject ? <span className="noteSubject">{note.subject}</span> : null}
      <span className="note-card-words">{note.text}</span>
      <span className="noteFrom">{note.isFromOther ? `From ${note.fromName}` : note.byline}</span>
    </>
  );
  return (
    <div
      className={note.isFromOther ? "note-card note-card-given" : "note-card"}
      data-note={note.id}
      style={{ borderLeftColor: note.isFromOther ? note.fromColor : undefined }}
    >
      {note.isMine ? (
        <>
          <button className="note-card-open" onClick={note.openIt}>
            {words}
          </button>
          <span className="note-grip" onPointerDown={note.down} title="Drag to the trash, a to-do list or a person">
            <svg viewBox="0 0 12 18" width="12" height="18" aria-hidden="true">
              {[3, 9, 15].map((y) => [3, 9].map((x) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.6" />))}
            </svg>
          </span>
        </>
      ) : (
        <div className="note-card-open">{words}</div>
      )}
    </div>
  );
}
