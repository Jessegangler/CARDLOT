// The show day planner's to-dos, drafted from the calendar. Nothing is added until a partner clicks.

import { useState } from "react";
import { nameOf, teamToPick } from "../../lib/team";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadEvents } from "../calendar/calendarApi";
import { addTodo, loadBoard } from "../home/todosApi";
import { todayLocal } from "../performance/dateRange";
import { addedTo, closeShows, daysAhead, draftsFor, nextShow, type Draft, type Show } from "./showDayLogic";
import { isUsed, loadShowJobs } from "./showJobsApi";

function dayWords(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** Reads the lists again first, so a to-do a partner added, or one saved by a try that failed, isn't added twice. */
async function addMissing(drafts: Draft[]): Promise<void> {
  const { tasks } = await loadBoard();
  for (const draft of drafts.filter((each) => each.owner && !addedTo(each, tasks))) {
    await addTodo(draft.owner, draft.text, "", false, draft.due, draft.key);
  }
}

interface Props {
  canChange: boolean;
  onTodosAdded: () => void;
}

export function ShowDayTodos({ canChange, onTodosAdded }: Props) {
  const calendar = useLoad(loadEvents);
  const board = useLoad(loadBoard);
  const jobs = useLoad(loadShowJobs);
  const saving = useAction();
  /** Who was picked here instead of the usual person, by draft. */
  const [picked, setPicked] = useState<Record<string, string>>({});

  const loadError = calendar.error || board.error || jobs.error;
  if (loadError) {
    return (
      <div role="alert" className="purchase-error">
        Could not load the show to-dos. {loadError}
      </div>
    );
  }
  if (!calendar.data || !board.data || !jobs.data) return <p>Loading the show to-dos…</p>;

  const today = todayLocal();
  const used = jobs.data.filter(isUsed);
  const ahead = daysAhead(used);
  const shows = closeShows(calendar.data, today, ahead);
  if (!shows.length) return <NoShow ahead={ahead} next={nextShow(calendar.data, today)} />;
  if (!used.length) return <p>No show jobs yet. The approver adds them under Settings › My business.</p>;

  const lists = board.data.tasks;
  const team = teamToPick().map((member) => member.id);
  const suggested = shows.flatMap((show) => draftsFor(show, used, team));
  const drafts = suggested.map((draft) => ({ ...draft, owner: picked[draft.key] ?? draft.owner }));
  const busy = saving.busy || board.loading;
  const reloadTodos = () => {
    board.reload();
    onTodosAdded();
  };
  const add = (wanted: Draft[]) => saving.run(() => addMissing(wanted).finally(reloadTodos));

  const toAdd = drafts.filter((draft) => !addedTo(draft, lists));

  return (
    <div className="card" style={{ padding: "0", overflow: "auto" }}>
      <div style={{ padding: "12px 14px", display: "flex", justifyContent: "space-between", gap: "8px" }}>
        <span className="lbl">
          To-dos for {shows.map((show) => `${show.name}, ${dayWords(show.day)}`).join(" and ")}
        </span>
        {canChange && toAdd.length ? (
          <button className="btn" disabled={busy || !toAdd.every((draft) => draft.owner)} onClick={() => add(drafts)}>
            Add all
          </button>
        ) : null}
      </div>
      {saving.error ? (
        <div role="alert" className="purchase-error">
          Not every to-do was added. The ones marked Added are saved. {saving.error}
        </div>
      ) : null}
      <div className="wide-table">
        <table>
          <thead>
            <tr>
              <th>Who</th>
              <th>What</th>
              <th>Due</th>
              <th aria-label="On the list"></th>
            </tr>
          </thead>
          <tbody>
            {drafts.map((draft) => {
              const has = addedTo(draft, lists);
              return (
                <tr key={draft.key} className="tr">
                  <td style={{ fontWeight: "700" }}>
                    {has || !canChange ? (
                      nameOf(has || draft.owner) || "Nobody yet"
                    ) : (
                      <select
                        className="in"
                        aria-label={`Who does: ${draft.text}`}
                        value={draft.owner}
                        onChange={(e) => setPicked({ ...picked, [draft.key]: e.target.value })}
                      >
                        <option value="">Pick who</option>
                        {teamToPick().map(({ id, name }) => (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        ))}
                      </select>
                    )}
                    {!has && draft.gone ? (
                      <div style={{ fontWeight: "400", color: "var(--muted)", fontSize: "13px" }}>
                        {nameOf(draft.gone)} can&apos;t be picked any more.
                      </div>
                    ) : null}
                  </td>
                  <td style={{ fontSize: "13px" }}>{draft.text}</td>
                  <td style={{ fontSize: "13px", whiteSpace: "nowrap" }}>{dayWords(draft.due)}</td>
                  <td>
                    {has ? (
                      <span style={{ color: "var(--muted)", fontSize: "13px" }}>Added</span>
                    ) : canChange ? (
                      <button className="btn2" disabled={busy || !draft.owner} onClick={() => add([draft])}>
                        Add
                      </button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function NoShow({ ahead, next }: { ahead: number; next: Show | null }) {
  return (
    <p>
      No card show {ahead === 1 ? "today or tomorrow" : `in the next ${ahead} days`}.
      {next ? ` The next one is ${next.name} on ${dayWords(next.day)}.` : " None is planned on the calendar."}
    </p>
  );
}
