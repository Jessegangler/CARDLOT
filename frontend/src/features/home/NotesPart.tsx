// The sticky notes of one person's board on a phone or tablet.

import { RecapNotes } from "../performance/recap/RecapNotes";
import { ClaimNotes } from "./ClaimNotes";
import { StickyNote } from "./StickyNote";
import type { BoardProps } from "./TodoCard";
import "./home.css";

export function NotesPart({ member, recaps, lost, openRecap }: BoardProps) {
  return (
    <div className="person-notes">
      <div className="todoNotesHead">
        <h2 className="lbl">{member.isYou ? "My sticky notes" : `Sticky notes for ${member.name}`}</h2>
        {member.isYou ? (
          <span className="notes-trash" data-trash>
            <span aria-hidden="true">🗑</span> Toss
          </span>
        ) : null}
      </div>
      {/* A claim or a recap opens only for the person it is for, so nobody else's board spends room on it here. */}
      {member.canOpenRecap ? (
        <div className="board-top">
          <ClaimNotes lost={lost} person={member.id} canOpen />
          <RecapNotes recaps={recaps} person={member.id} canOpen open={(period) => openRecap(period, member.id)} />
        </div>
      ) : null}
      {member.isYou || member.notes.length ? (
        <div
          className={member.boardCls}
          data-board={member.id}
          onPointerDown={member.pressBoard}
          onClick={member.clickBoard}
        >
          {member.notes.map((note) => (
            <StickyNote key={note.id} note={note} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
