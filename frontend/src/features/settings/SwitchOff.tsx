// Settings › Users and roles: the question before a login is switched off (#581).

import { useState } from "react";
import { personKey } from "../../app/session";
import { useAction } from "../bookkeeping/useLoad";
import { homeTeam } from "../home/homeTeam";
import { shownName, switchOff, type Person } from "./usersApi";

interface Props {
  person: Person;
  people: Person[];
  done: () => void;
  close: () => void;
}

export function SwitchOff({ person, people, done, close }: Props) {
  const [todosTo, setTodosTo] = useState("");
  const action = useAction();
  const name = shownName(person);
  // Only who has a board on Home, or the to-dos would be on nobody's.
  const boards = homeTeam().map(({ id }) => id);
  const others = people.filter(
    (each) => each.id !== person.id && !each.switched_off && boards.includes(personKey(each)),
  );
  const count = person.open_todos;

  return (
    <div className="set-card" role="group" aria-label={`Switch off ${name}`}>
      <div>
        <b>Switch off {name}?</b>
        <div className="set-about">
          They are signed out everywhere at once and can&apos;t sign in. Everything they did stays under their name, and
          you can switch them on again later.
        </div>
      </div>
      {count && others.length ? (
        <label>
          <span className="lbl">{count === 1 ? "Their open to-do goes to" : `Their ${count} open to-dos go to`}</span>
          <select className="in set-select" value={todosTo} onChange={(e) => setTodosTo(e.target.value)}>
            <option value="">Nobody: leave them on {name}&apos;s list</option>
            {others.map((each) => (
              <option key={each.id} value={each.id}>
                {shownName(each)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {action.error ? (
        <div role="alert" className="set-error">
          {action.error}
        </div>
      ) : null}
      <div className="set-row-buttons">
        <button
          className="btn"
          disabled={action.busy}
          onClick={() => action.run(() => switchOff(person.id, todosTo ? Number(todosTo) : null), done)}
        >
          Switch off
        </button>
        <button className="btn2" disabled={action.busy} onClick={close}>
          Keep
        </button>
      </div>
    </div>
  );
}
