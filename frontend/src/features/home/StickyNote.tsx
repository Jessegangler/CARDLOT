// One sticky note on a Home board. Its owner clicks an empty spot on their board to write one, says who it is for, and
// drags it onto that partner's board, or presses "Give to" (easier on a phone). The rules are in viewModel.js.

import { useRef } from "react";
import { css } from "../../lib/css";
import type { Item } from "../../app/types";

/** Keeps the cursor in the note's text while a button on the same note is pressed. */
const keepWriting = (event: React.MouseEvent) => event.preventDefault();

export function StickyNote({ note }: { note: Item }) {
  const text = useRef<HTMLTextAreaElement>(null);
  const giveButton = note.giveTo ? (
    <button className="noteButton noteGive" onMouseDown={keepWriting} onClick={note.give}>
      Give to {note.giveTo}
    </button>
  ) : null;
  return (
    <div className={`sticky ${note.cls}`} data-note={note.id} onPointerDown={note.down} style={css(note.style)}>
      {note.editing ? (
        <>
          <div className="noteFor" role="group" aria-label="Who is this note for?">
            <span>For</span>
            {note.forChoices.map((choice: Item) => (
              <button
                key={choice.name}
                className="noteButton"
                aria-pressed={choice.on}
                onMouseDown={keepWriting}
                onClick={choice.pick}
              >
                {choice.label}
              </button>
            ))}
          </div>
          {note.subjectChoices.length ? (
            <div className="noteFor" role="group" aria-label="Subject">
              {note.subjectChoices.map((choice: Item) => (
                <button
                  key={choice.name}
                  className="noteButton"
                  aria-pressed={choice.on}
                  onMouseDown={keepWriting}
                  onClick={choice.pick}
                >
                  {choice.name}
                </button>
              ))}
            </div>
          ) : null}
          <textarea
            ref={text}
            autoFocus
            value={note.text}
            onChange={note.setText}
            onBlur={note.finish}
            placeholder="Write a note…"
            aria-label="Note text"
          />
          <div className="noteActions">
            <button className="noteButton" onMouseDown={keepWriting} onClick={() => text.current?.blur()}>
              Done
            </button>
            {giveButton}
          </div>
        </>
      ) : (
        <>
          {note.subject ? <div className="noteSubject">{note.subject}</div> : null}
          <div className="noteText">{note.text}</div>
          {giveButton}
        </>
      )}
      <div className="noteFrom">{note.byline}</div>
    </div>
  );
}
