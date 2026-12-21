/**
 * The dashboard's Tasks card, like Xero's: a "New task" button and a box to write a task name, the open tasks
 * with a tick box each, then what the books are waiting on, in groups that fold away. Banking lists each money
 * account with statement lines still to reconcile ("Reconcile 13 items, JLJCARDLOT LLC · xxxx1681"); clicking
 * one opens Reconcile on that account.
 */

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { booksApi, type DashboardFigures } from "../../api";
import { bankAccountLabel } from "../../format";
import type { GoTo } from "../../navigation";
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
  const nothingWaiting =
    openTasks.length === 0 && reconcileTasks.length === 0 && payoutsWaiting === 0 && draftsToPost === 0;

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

      {reconcileTasks.length > 0 ? (
        <TaskGroup title="Banking">
          {reconcileTasks.map((task) => (
            <TaskLine
              key={task.account_id}
              label={`Reconcile ${countOf(task.lines_to_reconcile, "item", "items")}`}
              detail={bankAccountLabel(task)}
              onOpen={() => go("reconcile", task.account_id)}
            />
          ))}
        </TaskGroup>
      ) : null}
      {payoutsWaiting > 0 ? (
        <TaskGroup title="Payouts">
          <TaskLine
            label={`Review ${countOf(payoutsWaiting, "payout", "payouts")}`}
            detail="eBay and Whatnot"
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
      {nothingWaiting && !tasks.loading ? <p className="bkMuted bkTasksEmpty">Nothing waiting on you.</p> : null}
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

function TaskLine({ label, detail, onOpen }: { label: string; detail: string; onOpen: () => void }) {
  return (
    <button className="bkTask" onClick={onOpen} aria-label={`${label}, ${detail}`}>
      <span className="bkTaskLabel">{label}</span>
      <span className="bkMuted">{detail}</span>
    </button>
  );
}
