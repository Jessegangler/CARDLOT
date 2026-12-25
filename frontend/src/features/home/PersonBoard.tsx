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

export function PersonBoard({ member, recaps, lost, openRecap, size, score }: PersonBoardProps) {
  const tasks = todayTasks(member.tasks);
  if (!member.isYou && !tasks.length && !member.notes.length) {
    return (
      <p className="person-board-empty" style={{ borderLeftColor: member.color }}>
        Nothing on {member.name}&apos;s board right now.{score ? ` This month: ${scoreWords(score)}.` : ""}
      </p>
    );
  }
  const list = <TodoPart key="list" member={member} tasks={tasks} score={score} />;
  const notes = <NotesPart key="notes" member={member} recaps={recaps} lost={lost} openRecap={openRecap} />;
  return (
    <section
      className={member.isYou ? "card person-board" : "card person-board person-board-read"}
      aria-label={member.isYou ? "My board" : `${member.name}'s board`}
      style={{ borderTopColor: member.color }}
    >
      {size === "phone" ? [notes, list] : [list, notes]}
    </section>
  );
}

const SHOWN = 6;

function TodoPart({ member, tasks, score }: { member: HomeMember; tasks: Item[]; score?: Score }) {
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
          {member.isYou ? "Nothing to do. Write a note and make it a to-do." : "Nothing to do right now."}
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
