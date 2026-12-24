// The show day planner's to-dos, drafted from the calendar. Nothing is added until a partner clicks.

import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadEvents } from "../calendar/calendarApi";
import { addTodo, loadBoard } from "../home/todosApi";
import { todayLocal } from "../performance/dateRange";
import { closeShows, draftsFor, isAdded, nextShow, type Draft, type Show } from "./showDayLogic";

function dayWords(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** Reads the lists again first, so a to-do a partner added, or one saved by a try that failed, isn't added twice. */
async function addMissing(drafts: Draft[]): Promise<void> {
  const { tasks } = await loadBoard();
  for (const draft of drafts.filter((each) => !isAdded(each, tasks))) {
    await addTodo(draft.owner, draft.text, "", false, draft.due);
  }
}

interface Props {
  canChange: boolean;
  onTodosAdded: () => void;
}

export function ShowDayTodos({ canChange, onTodosAdded }: Props) {
  const calendar = useLoad(loadEvents);
  const board = useLoad(loadBoard);
  const saving = useAction();

  const loadError = calendar.error || board.error;
  if (loadError) {
    return (
      <div role="alert" className="purchase-error">
        Could not load the show to-dos. {loadError}
      </div>
    );
  }
  if (!calendar.data || !board.data) return <p>Loading the show to-dos…</p>;

  const today = todayLocal();
  const shows = closeShows(calendar.data, today);
  if (!shows.length) return <NoShow next={nextShow(calendar.data, today)} />;

  const lists = board.data.tasks;
  const drafts = shows.flatMap(draftsFor);
  const busy = saving.busy || board.loading;
  const reloadTodos = () => {
    board.reload();
    onTodosAdded();
  };
  const add = (wanted: Draft[]) => saving.run(() => addMissing(wanted).finally(reloadTodos));

  return (
    <div className="card" style={{ padding: "0", overflow: "auto" }}>
      <div style={{ padding: "12px 14px", display: "flex", justifyContent: "space-between", gap: "8px" }}>
        <span className="lbl">
          To-dos for {shows.map((show) => `${show.name}, ${dayWords(show.day)}`).join(" and ")}
        </span>
        {canChange && drafts.some((draft) => !isAdded(draft, lists)) ? (
          <button className="btn" disabled={busy} onClick={() => add(drafts)}>
            Add all
          </button>
        ) : null}
      </div>
      {saving.error ? (
        <div role="alert" className="purchase-error">
          Not every to-do was added. The ones marked Added are saved. {saving.error}
        </div>
      ) : null}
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
          {drafts.map((draft) => (
            <tr key={`${draft.owner} ${draft.text} ${draft.due}`} className="tr">
              <td style={{ fontWeight: "700" }}>{draft.owner}</td>
              <td style={{ fontSize: "13px" }}>{draft.text}</td>
              <td style={{ fontSize: "13px", whiteSpace: "nowrap" }}>{dayWords(draft.due)}</td>
              <td>
                {isAdded(draft, lists) ? (
                  <span style={{ color: "var(--muted)", fontSize: "13px" }}>Added</span>
                ) : canChange ? (
                  <button className="btn2" disabled={busy} onClick={() => add([draft])}>
                    Add
                  </button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NoShow({ next }: { next: Show | null }) {
  return (
    <p>
      No card show today or tomorrow.
      {next ? ` The next one is ${next.name} on ${dayWords(next.day)}.` : " None is planned on the calendar."}
    </p>
  );
}
