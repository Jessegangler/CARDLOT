// Settings › My business › Goals: who sees one goal (#516). Everyone who may see profit, or only the roles picked.

import type { Role } from "../../app/session";
import { useAction } from "../bookkeeping/useLoad";
import type { GoalMeasure } from "../performance/goalLogic";
import { saveGoalAudience, type GoalAudiences } from "../performance/performanceApi";
import type { PeriodLength } from "../performance/purchases/purchasesLogic";
import { ROLE_NAMES } from "./usersApi";

interface Props {
  length: PeriodLength;
  measure: GoalMeasure;
  seenBy: GoalAudiences;
  saved: () => void;
}

export function GoalAudience({ length, measure, seenBy, saved }: Props) {
  const saving = useAction();
  const picked = seenBy.audiences[measure.key] ?? null;
  const pick = (roles: string[] | null) => saving.run(() => saveGoalAudience(measure.key, roles, length), saved);
  const flip = (key: string) =>
    pick(picked?.includes(key) ? picked.filter((each) => each !== key) : [...(picked ?? []), key]);

  // Everyone who may see profit may change goals too, so there is nobody to keep a goal from.
  if (!seenBy.roles.length) return null;
  return (
    <>
      <div className="perf-splits" role="group" aria-label={`Who sees ${measure.label.toLowerCase()} each ${length}`}>
        <Choice name="Everyone who sees profit" on={picked === null} busy={saving.busy} choose={() => pick(null)} />
        {seenBy.roles.map(({ key, own_name }) => (
          <Choice
            key={key}
            name={own_name ?? ROLE_NAMES[key as Role]}
            on={picked?.includes(key) ?? false}
            busy={saving.busy}
            choose={() => flip(key)}
          />
        ))}
      </div>
      {picked?.length === 0 ? <p className="lbl">Only people who may change goals see this one.</p> : null}
      {saving.error ? (
        <div role="alert" className="set-error">
          {saving.error}
        </div>
      ) : null}
    </>
  );
}

function Choice({ name, on, busy, choose }: { name: string; on: boolean; busy: boolean; choose: () => void }) {
  return (
    <button
      type="button"
      className={on ? "chip perf-split on" : "chip perf-split"}
      aria-pressed={on}
      disabled={busy}
      onClick={choose}
    >
      {name}
    </button>
  );
}
