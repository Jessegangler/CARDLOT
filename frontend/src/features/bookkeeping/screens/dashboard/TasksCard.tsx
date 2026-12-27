/**
 * The dashboard's Tasks card, like Xero's: a "New task" button and a box to write a task name, the open tasks
 * with a tick box each, then what the books are waiting on, in groups that fold away. Banking always lists every
 * money account, even at "Reconcile 0 items" ("Reconcile 13 items, JLJCARDLOT LLC · xxxx1681"); clicking one
 * opens Reconcile on that account, so the card is also the quick way in. A long list shows only its oldest three
 * lines and "+24 more".
 */

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { booksApi, type DashboardFigures } from "../../api";
import { bankAccountLabel, money, shortDate } from "../../format";
import { payoutPlatforms, type GoTo } from "../../navigation";
import { ErrorNote } from "../../ui";
import { useAction, useLoad } from "../../useLoad";

type ReconcileTask = DashboardFigures["reconcile_tasks"][number];

interface TasksCardProps {
  reconcileTasks: ReconcileTask[];
  payoutsWaiting: number;
  draftsToPost: number;
  go: GoTo;
}

/** "Reconcile 1 item", "Review 3 payouts". */
function countOf(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function TasksCard({ reconcileTasks, payoutsWaiting, draftsToPost, go }: TasksCardProps) {
  const tasks = useLoad(() => booksApi.tasks());
  const [name, setName] = useState("");
  const nameBox = useRef<HTMLInputElement>(null);
  const save = useAction();
  const openTasks = tasks.data ?? [];

  function addTask(event: FormEvent) {
    event.preventDefault();
    const typed = name.trim();
    if (!typed) return;
    save.run(async () => {
      await booksApi.addTask(typed);
      setName("");
    }, tasks.reload);
  }

  return (
    <section className="card bkTasksCard">
      <div className="bkTasksHead">
        <b>Tasks</b>
        <button className="bkSmallButton" onClick={() => nameBox.current?.focus()}>
          New task
        </button>
      </div>
      <form className="bkTaskForm" onSubmit={addTask}>
        <input
          ref={nameBox}
          className="in"
          placeholder="Write a task name"
          aria-label="Task name"
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="bkRoundButton" aria-label="Add task" disabled={save.busy || !name.trim()}>
          +
        </button>
      </form>
      <ErrorNote text={save.error || tasks.error} />

      {openTasks.map((task) => (
        <label key={task.id} className="bkOwnTask">
          <input
            type="checkbox"
            disabled={save.busy}
            onChange={() => save.run(() => booksApi.completeTask(task.id), tasks.reload)}
          />
          {task.name}
        </label>
      ))}

      <TaskGroup title="Banking">
        {reconcileTasks.map((task) => (
          <TaskLine
            key={task.account_id}
            label={`Reconcile ${countOf(task.lines_to_reconcile, "item", "items")}`}
            detail={bankAccountLabel(task)}
            onOpen={() => go("reconcile", task.account_id)}
          >
            <LinePreview task={task} />
          </TaskLine>
        ))}
        {reconcileTasks.length === 0 ? (
          <TaskLine label="Reconcile 0 items" detail="No bank accounts yet" onOpen={() => go("reconcile")} />
        ) : null}
      </TaskGroup>
      {payoutsWaiting > 0 ? (
        <TaskGroup title="Payouts">
          <TaskLine
            label={`Review ${countOf(payoutsWaiting, "payout", "payouts")}`}
            // With one of the two turned off (#492), these can still be its payouts, so neither is named.
            detail={payoutPlatforms().length === 2 ? payoutPlatforms().join(" and ") : "Waiting to be checked"}
            onOpen={() => go("payouts")}
          />
        </TaskGroup>
      ) : null}
      {draftsToPost > 0 ? (
        <TaskGroup title="Journals">
          <TaskLine
            label={`Post ${countOf(draftsToPost, "draft entry", "draft entries")}`}
            detail="Manual journals"
            onOpen={() => go("journals")}
          />
        </TaskGroup>
      ) : null}
    </section>
  );
}

/** A group that folds away, open to start with, like Xero's "⌄ Banking". */
function TaskGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="bkTaskGroup" open>
      <summary className="bkTaskGroupTitle">{title}</summary>
      {children}
    </details>
  );
}

interface TaskLineProps {
  label: string;
  detail: string;
  onOpen: () => void;
  children?: ReactNode;
}

function TaskLine({ label, detail, onOpen, children }: TaskLineProps) {
  return (
    <button className="bkTask" onClick={onOpen} aria-label={`${label}, ${detail}`}>
      <span className="bkTaskLabel">{label}</span>
      <span className="bkMuted">{detail}</span>
      {children}
    </button>
  );
}

/** The oldest few statement lines waiting, then how many more there are. */
function LinePreview({ task }: { task: ReconcileTask }) {
  if (task.first_lines.length === 0) return null;
  const more = task.lines_to_reconcile - task.first_lines.length;
  return (
    <span className="bkTaskPreview">
      {task.first_lines.map((line, index) => (
        <span key={index} className="bkTaskPreviewLine">
          <span>{shortDate(line.line_date)}</span>
          <span className="bkTaskPreviewText">{line.description}</span>
          <span>{money(line.amount_cents)}</span>
        </span>
      ))}
      {more > 0 ? <span className="bkMuted">+{more} more</span> : null}
    </span>
  );
}
