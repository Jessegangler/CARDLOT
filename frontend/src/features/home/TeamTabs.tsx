// The rest of the team: a small card each, all in sight, with their open to-dos, notes and how they keep up. Pressing
// one shows that person's board right under the cards. On a desktop a note dragged onto a card is given to that person.

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Score } from "../operations/track/trackApi";
import type { HomeMember } from "./homeTeam";
import "./home.css";
import { ScoreBar } from "./ScoreBar";

interface TeamTabsProps {
  members: HomeMember[];
  /** How each person keeps up with their due dates. Left out where that has a box of its own. */
  scores?: Score[];
  /** Which half of the boards is on. */
  shows: { todos: boolean; notes: boolean };
  /** Draws the board of the chosen person. */
  children: (member: HomeMember) => ReactNode;
}

const STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export function TeamTabs({ members, scores, shows, children }: TeamTabsProps) {
  const [chosenId, setChosenId] = useState("");
  const tabs = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const prefix = useId();
  const chosen = members.find((member) => member.id === chosenId) ?? members[0];
  if (!chosen) return null;

  const choose = (member: HomeMember) => {
    setChosenId(member.id);
    // With many people the board can start below the screen.
    requestAnimationFrame(() => panel.current?.scrollIntoView?.({ block: "nearest" }));
  };
  const onArrow = (event: KeyboardEvent) => {
    const at = members.indexOf(chosen);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? members.length - 1
          : event.key in STEPS
            ? (at + STEPS[event.key] + members.length) % members.length
            : -1;
    if (next < 0) return;
    event.preventDefault();
    setChosenId(members[next].id);
    tabs.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
  };

  return (
    <div className="team">
      <div ref={tabs} role="tablist" aria-label="The team's boards" className="team-tabs" onKeyDown={onArrow}>
        {members.map((member) => (
          <TeamTab
            key={member.id}
            id={`${prefix}-${member.id}`}
            panelId={`${prefix}-board`}
            member={member}
            score={scores?.find((score) => score.owner === member.id)}
            shows={shows}
            isChosen={member === chosen}
            choose={() => choose(member)}
          />
        ))}
      </div>
      <div
        ref={panel}
        role="tabpanel"
        id={`${prefix}-board`}
        aria-labelledby={`${prefix}-${chosen.id}`}
        className="team-panel"
      >
        {children(chosen)}
      </div>
    </div>
  );
}

interface TeamTabProps {
  id: string;
  panelId: string;
  member: HomeMember;
  score?: Score;
  shows: TeamTabsProps["shows"];
  isChosen: boolean;
  choose: () => void;
}

function TeamTab({ id, panelId, member, score, shows, isChosen, choose }: TeamTabProps) {
  const late = !shows.todos ? 0 : member.tasks.filter((task) => task.overdue).length;
  const notes = shows.notes ? member.notes.length : 0;
  return (
    <button
      id={id}
      role="tab"
      aria-selected={isChosen}
      aria-controls={panelId}
      tabIndex={isChosen ? 0 : -1}
      className="team-tab"
      data-board={member.id}
      style={{ borderTopColor: member.color }}
      onClick={choose}
    >
      <span className="team-tab-name">{member.name}</span>
      <span className="team-tab-counts">
        {shows.todos ? <span>{member.count ? `${member.count} open` : "Nothing open"}</span> : null}
        {late ? <span className="team-tab-late">{late} overdue</span> : null}
        {notes ? <span className="team-tab-notes">{notes === 1 ? "1 note" : `${notes} notes`}</span> : null}
      </span>
      {score ? <ScoreBar score={score} /> : null}
    </button>
  );
}
