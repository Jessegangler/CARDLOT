// One person's board on a phone or tablet: what they have to do and their sticky notes, together. A phone shows the notes
// first, because they take one row however many there are, while a long list would push them off the screen.

import { useState } from "react";
import type { Score } from "../operations/track/trackApi";
import type { Item } from "../../app/types";
import { scoreWords, todayTasks, type HomeMember } from "./homeTeam";
import { NotesPart } from "./NotesPart";
import type { BoardProps } from "./TodoCard";
import { TodoRow } from "./TodoRow";
import type { ScreenSize } from "../../lib/useScreenSize";
import "./home.css";

interface PersonBoardProps extends BoardProps {
  size: ScreenSize;
  score?: Score;
}

export function PersonBoard({ member, recaps, lost, shows, openRecap, size, score }: PersonBoardProps) {
  const tasks = todayTasks(member.tasks);
  const isEmpty = !(shows.todos && tasks.length) && !(shows.notes && member.notes.length);
  if (!member.isYou && isEmpty) {
    return (
      <p className="person-board-empty" style={{ borderLeftColor: member.color }}>
        Nothing on {member.name}&apos;s board right now.{score ? ` This month: ${scoreWords(score)}.` : ""}
      </p>
    );
  }
  const list = shows.todos ? <TodoPart key="list" {...{ member, tasks, score }} canTakeNotes={shows.notes} /> : null;
  const notes = shows.notes ? <NotesPart key="notes" {...{ member, recaps, lost, openRecap }} /> : null;
  return (
    <section
      className={[
        "card person-board",
        member.isYou ? "" : "person-board-read",
        shows.todos && shows.notes ? "" : "person-board-half",
      ].join(" ")}
      aria-label={member.isYou ? "My board" : `${member.name}'s board`}
      style={{ borderTopColor: member.color }}
    >
      {size === "phone" ? [notes, list] : [list, notes]}
    </section>
  );
}

const SHOWN = 6;

interface TodoPartProps {
  member: HomeMember;
  tasks: Item[];
  score?: Score;
  canTakeNotes: boolean;
}

function TodoPart({ member, tasks, score, canTakeNotes }: TodoPartProps) {
  const [showsAll, setShowsAll] = useState(false);
  const late = tasks.filter((task) => task.overdue).length;
  const today = tasks.filter((task) => task.dueToday).length;
  const shown = showsAll ? tasks : tasks.slice(0, SHOWN);
  return (
    <div className="person-todos" data-todo={member.id}>
      <div className="person-head">
        <h2 className="person-title">
          {member.name} to do {member.youTag ? <span>{member.youTag}</span> : null}
        </h2>
        {late ? <span className="chip person-late">{late} overdue</span> : null}
        {today ? <span className="chip person-today">{today} today</span> : null}
        <span className="chip person-open">{member.count} open</span>
      </div>
      {tasks.length ? null : (
        <p className="home-stat-note">
          {member.isYou && canTakeNotes
            ? "Nothing to do. Write a note and make it a to-do."
            : "Nothing to do right now."}
        </p>
      )}
      {shown.map((task) => (
        <TodoRow key={task.key ?? task.id} task={task} />
      ))}
      {tasks.length > SHOWN ? (
        <button className="home-link" aria-expanded={showsAll} onClick={() => setShowsAll(!showsAll)}>
          {showsAll ? "Show fewer" : `Show all ${tasks.length}`}
        </button>
      ) : null}
      {score ? <p className="person-score">This month: {scoreWords(score)}</p> : null}
    </div>
  );
}
