// One person's board as the desktop shows it: their to-do list on the left, their sticky notes on the right.

import type { Item } from "../../app/types";
import type { LostCard } from "../inventory/returns/lostCardsApi";
import { RecapNotes } from "../performance/recap/RecapNotes";
import type { RecapNotesState } from "../performance/recap/useRecapNotes";
import { ClaimNotes } from "./ClaimNotes";
import type { HomeMember } from "./homeTeam";
import { StickyNote } from "./StickyNote";
import { ThrownNote } from "./ThrownNote";
import { TodoRow } from "./TodoRow";

export interface BoardProps {
  member: HomeMember;
  recaps: RecapNotesState;
  /** Cards lost in the mail: a claim still to be filed is a note on the board of who files it. */
  lost: LostCard[];
  /** Opens Performance with this recap playing. */
  openRecap: (period: Item, person: string) => void;
}

export function TodoCard({ member: m, recaps, lost, openRecap }: BoardProps) {
  return (
    <section className="card todoCard" style={{ borderTop: `5px solid ${m.color}` }}>
      <div className="todoList" data-todo={m.id}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px" }}>
          <span
            style={{
              font: "400 24px 'Bebas Neue', Impact, sans-serif",
              letterSpacing: ".05em",
              color: "var(--ink)",
            }}
          >
            {m.name}
            {" to do "}
            <span style={{ font: "600 12px Inter", color: "var(--muted)", letterSpacing: "0" }}>{m.youTag}</span>
          </span>
          <span className="chip" style={{ background: "var(--track)", color: "var(--muted2)" }}>
            {m.count}
            {" open"}
          </span>
        </div>
        {m.tasks.map((task: Item) => (
          <TodoRow key={task.key ?? task.id} task={task} />
        ))}
        <div style={{ fontSize: "12px", color: "var(--muted)", marginTop: "6px" }}>{m.dropHint}</div>
      </div>
      <div className="todoNotesHead">
        <span className="lbl" style={{ color: "#8a6d1a" }}>
          {"Sticky notes for "}
          {m.name}
        </span>
        {m.canWrite ? (
          // For the keyboard: it does what the words say, without a spot to click.
          <button className="note-hint" onClick={m.writeNote}>
            {m.noteHint}
          </button>
        ) : (
          <span className="note-hint">{m.noteHint}</span>
        )}
      </div>
      <div className="board-top">
        <ClaimNotes lost={lost} person={m.id} canOpen={m.canOpenRecap} />
        <RecapNotes recaps={recaps} person={m.id} canOpen={m.canOpenRecap} open={(period) => openRecap(period, m.id)} />
      </div>
      <div className={m.boardCls} data-board={m.id} onPointerDown={m.pressBoard} onClick={m.clickBoard}>
        {m.notes.map((n: Item) => (
          <StickyNote key={n.id} note={n} />
        ))}
        {m.bringBack ? <ThrownNote bringBack={m.bringBack} /> : null}
      </div>
    </section>
  );
}
