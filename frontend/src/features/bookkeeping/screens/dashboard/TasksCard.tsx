/**
 * The dashboard's Tasks card, like Xero's: what is waiting on Jesse, grouped, each line opening the screen
 * where it gets done. Banking lists each money account with statement lines still to reconcile.
 */

import type { DashboardFigures } from "../../api";
import { bankAccountLabel } from "../../format";
import type { GoTo } from "../../navigation";
import { Card } from "../../ui";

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
  const nothingWaiting = reconcileTasks.length === 0 && payoutsWaiting === 0 && draftsToPost === 0;
  return (
    <Card title="Tasks" flow="B11">
      {nothingWaiting ? <p className="bkMuted">Nothing waiting on you.</p> : null}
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
    </Card>
  );
}

function TaskGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bkTaskGroup">
      <div className="bkTaskGroupTitle">{title}</div>
      {children}
    </div>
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
