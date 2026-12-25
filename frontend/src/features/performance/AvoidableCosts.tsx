// Performance › Fees and expenses: the money we could have kept, and under it what we learned from it. The lost cards
// and the sales that fees ate come from the records, over all time. Each cost adds its lesson by itself (costLessons.ts).

import { useLoad } from "../bookkeeping/useLoad";
import { cardLink, useCardSaved } from "../inventory/cards/cardLink";
import { loadAvoidableCosts, type AvoidableCost } from "./avoidableCostsApi";
import { learnFrom, type CostLesson } from "./costLessons";
import { dayLabel } from "./dateRange";
import { MAILING_LESSONS } from "./mailingLessons";
import { Problem } from "./page";
import { money } from "./salesLogic";

export function AvoidableCosts() {
  const { data: costs, error, reload } = useLoad(loadAvoidableCosts);
  useCardSaved(reload);
  if (!costs) return <Problem error={error} />;
  return (
    <>
      <CostList costs={costs} />
      <Lessons learned={learnFrom(costs)} />
    </>
  );
}

function CostList({ costs }: { costs: AvoidableCost[] }) {
  const lost = costs.filter((cost) => cost.kind === "lost_card");
  const highFees = costs.filter((cost) => cost.kind === "high_fees");
  return (
    <section className="card perf-notes">
      <div className="lbl">Avoidable costs, all time</div>
      <div className="perf-note">
        {lost.length} lost {lost.length === 1 ? "card" : "cards"} that cost us {money(sumOf(lost), true)}.{" "}
        {highFees.length} {highFees.length === 1 ? "sale" : "sales"} where fees and shipping took more than half the
        price, {money(sumOf(highFees), true)} in all.
      </div>
      <div className="perf-scroll" tabIndex={0} role="region" aria-label="Avoidable costs">
        {costs.length === 0 ? <div className="perf-empty">Nothing on record.</div> : null}
        {costs.map((cost) => (
          <div
            key={`${cost.kind} ${cost.card_id}`}
            className="perf-listed"
            {...cardLink({ id: cost.card_id, title: cost.description })}
          >
            <span className="perf-sale-card">
              <b>{cost.description}</b>
              <span>{reason(cost)}</span>
            </span>
            <b>{money(cost.amount_cents, true)}</b>
          </div>
        ))}
      </div>
    </section>
  );
}

function Lessons({ learned }: { learned: CostLesson[] }) {
  return (
    <section className="card perf-notes">
      <div className="lbl">Lessons learned</div>
      <div className="perf-note">Each avoidable cost above adds its lesson here, the most expensive first.</div>
      {learned.map((lesson) => (
        <LessonRow
          key={lesson.title}
          {...lesson}
          source={`From ${lesson.costs} ${lesson.costs === 1 ? "cost" : "costs"}, ${money(lesson.cents, true)}`}
        />
      ))}
      {MAILING_LESSONS.map((lesson) => (
        <LessonRow key={lesson.title} {...lesson} source={lesson.from} />
      ))}
    </section>
  );
}

function LessonRow({ title, why, source }: { title: string; why: string; source: string }) {
  return (
    <div className="perf-listed">
      <span className="perf-sale-card">
        <b>{title}</b>
        <span>{why}</span>
      </span>
      <span className="chip">{source}</span>
    </div>
  );
}

const sumOf = (costs: AvoidableCost[]) => costs.reduce((sum, cost) => sum + cost.amount_cents, 0);

function reason(cost: AvoidableCost): string {
  const day = cost.on ? `${dayLabel(cost.on, true)} · ` : "";
  if (cost.price_cents === null) {
    if (!cost.note) return `${day}Lost, no reason noted`;
    return day + (/lost/i.test(cost.note) ? cost.note : `Lost: ${cost.note}`);
  }
  return `${day}Fees and shipping on a ${money(cost.price_cents, true)} sale`;
}
