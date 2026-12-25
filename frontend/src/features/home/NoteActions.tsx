// What you can do with an open sticky note, the same on every screen: say who it is for and what it is about, give it, make it a to-do or
// throw it away. Buttons, so nothing needs dragging.

import type { Item } from "../../app/types";
import "./home.css";
import { keepWriting } from "./keepWriting";

export function NoteFor({ note }: { note: Item }) {
  if (note.forChoices.length < 2) return null; // Nobody else to give it to.
  return (
    <div className="noteFor" role="group" aria-label="Who is this note for?">
      <span>For</span>
      {note.forChoices.map((choice: Item) => (
        <button
          key={choice.id}
          className="noteButton"
          aria-pressed={choice.on}
          onMouseDown={keepWriting}
          onClick={choice.pick}
        >
          {choice.label}
        </button>
      ))}
    </div>
  );
}

/** What the note is about. Nothing to pick in a shop with no subjects. */
export function NoteSubject({ note }: { note: Item }) {
  if (!note.subjectChoices.length) return null;
  return (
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
  );
}

export function NoteActions({ note, close }: { note: Item; close: () => void }) {
  return (
    <div className="noteActions">
      {note.giveTo ? (
        <button className="noteButton noteGive" onMouseDown={keepWriting} onClick={note.give}>
          Give to {note.giveTo}
        </button>
      ) : null}
      {note.takeOn ? (
        <button className="noteButton noteTake" onMouseDown={keepWriting} onClick={note.takeOn}>
          Make it a to-do
        </button>
      ) : null}
      <button className="noteButton" onMouseDown={keepWriting} onClick={note.throwAway}>
        Throw away
      </button>
      <button className="noteButton" onMouseDown={keepWriting} onClick={close}>
        {note.editing ? "Done" : "Close"}
      </button>
    </div>
  );
}
