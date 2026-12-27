// The coming deadlines on Sabo's Operations, each with a short checklist a partner can put on someone's to-dos.
// Nothing is added until "Add to to-dos" is pressed.

import { useState } from "react";
import { goTo } from "../../lib/goTo";
import { teamToPick } from "../../lib/team";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadEvents, loadPaperDates } from "../calendar/calendarApi";
import { addTodo, loadBoard, type HomeTask } from "../home/todosApi";
import { DAYS_AHEAD, DAYS_BACK, deadlinesAround, onList, stepsFor, type Deadline } from "./deadlinesLogic";

const loadDates = () => Promise.all([loadEvents(), loadPaperDates()]);

type Lists = Record<string, HomeTask[]>;

interface Props {
  canChange: boolean;
  onTodosAdded: () => void;
}

export function Deadlines({ canChange, onTodosAdded }: Props) {
  const dates = useLoad(loadDates);
  const board = useLoad(loadBoard);
  const [openRow, setOpenRow] = useState("");
  const deadlines = dates.data ? deadlinesAround(...dates.data, new Date()) : [];
  const problem = dates.error || board.error;
  const reloadTodos = () => {
    board.reload();
    onTodosAdded();
  };

  return (
    <div className="card" style={{ display: "grid", gap: "8px" }}>
      {problem ? (
        <div role="alert" className="purchase-error">
          {problem}
        </div>
      ) : null}
      {!dates.data && !dates.error ? <span>Loading…</span> : null}
      {dates.data && !dates.error && deadlines.length === 0 ? (
        <p style={{ margin: 0 }}>
          No deadlines on the calendar or company papers in the next {DAYS_AHEAD} days or the last {DAYS_BACK}.
        </p>
      ) : null}
      {deadlines.map((deadline) => {
        const row = `${deadline.date} ${deadline.title}`;
        return (
          <div key={row}>
            <button
              className="acctLink"
              aria-expanded={row === openRow}
              onClick={() => setOpenRow(row === openRow ? "" : row)}
            >
              <b>{dayWords(deadline.date)}</b> {deadline.title}
            </button>
            {deadline.past ? <span style={{ color: "var(--muted)", fontSize: "13px" }}> · date passed</span> : null}
            {row === openRow ? (
              <Checklist deadline={deadline} lists={board.data?.tasks} canChange={canChange} onAdded={reloadTodos} />
            ) : null}
          </div>
        );
      })}
      <div>
        <button className="btn2" onClick={() => goTo({ screen: "calendar" })}>
          Open the calendar
        </button>
      </div>
    </div>
  );
}

interface ChecklistProps {
  deadline: Deadline;
  /** Everyone's to-dos. Missing until they have loaded, so nothing can be added twice meanwhile. */
  lists: Lists | undefined;
  canChange: boolean;
  onAdded: () => void;
}

function Checklist({ deadline, lists, canChange, onAdded }: ChecklistProps) {
  const [owner, setOwner] = useState("");
  const add = useAction();
  const steps = stepsFor(deadline);
  const added = (list: HomeTask[], text: string) => onList(list, text, deadline.date);
  const ownList = lists?.[owner] ?? [];
  const allAdded = steps.every(({ text }) => added(ownList, text));

  const addMissing = () =>
    add.run(async () => {
      // Read again first: another partner may have added these since this page opened.
      const fresh = (await loadBoard()).tasks[owner] ?? [];
      try {
        for (const { text } of steps) {
          if (!added(fresh, text)) await addTodo(owner, text, "", false, deadline.date);
        }
      } finally {
        onAdded(); // Also after a failure, so the steps that did get added show as added.
      }
    });

  return (
    <div style={{ padding: "6px 0 6px 14px", display: "grid", gap: "6px" }}>
      <ul style={{ margin: 0, paddingLeft: "18px" }}>
        {steps.map(({ step, text }) => (
          <li key={step}>
            {step}
            {added(ownList, text) ? <b> · added</b> : null}
          </li>
        ))}
      </ul>
      {canChange ? (
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <select
            className="in"
            aria-label="Whose to-dos"
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
            style={{ width: "auto" }}
          >
            <option value="">Pick who</option>
            {teamToPick().map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <button className="btn" disabled={!owner || !lists || allAdded || add.busy} onClick={addMissing}>
            {allAdded ? "All added" : "Add to to-dos"}
          </button>
        </div>
      ) : null}
      {add.error ? (
        <div role="alert" className="purchase-error">
          {add.error}
        </div>
      ) : null}
    </div>
  );
}

/** "2026-12-31" as "Thu, Dec 31, 2026". */
function dayWords(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
