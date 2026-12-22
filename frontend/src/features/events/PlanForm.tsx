// The name, date and place of a card show, for a new one and for changing a planned one.

import { useState } from "react";
import { useAction } from "../bookkeeping/useLoad";
import { todayLocal } from "../performance/dateRange";
import type { Plan } from "./eventsApi";

interface PlanFormProps {
  plan?: Plan;
  /** What the button says. */
  save: string;
  onSave: (plan: Plan) => Promise<unknown>;
  onCancel: () => void;
}

export function PlanForm({ plan, save, onSave, onCancel }: PlanFormProps) {
  const [name, setName] = useState(plan?.name ?? "");
  const [date, setDate] = useState(plan?.show_date ?? todayLocal());
  const [place, setPlace] = useState(plan?.place ?? "");
  const { busy, error, run } = useAction();
  return (
    <form
      className="events-form"
      onSubmit={(e) => {
        e.preventDefault();
        void run(() => onSave({ name: name.trim(), show_date: date, place: place.trim() }));
      }}
    >
      <label>
        <span className="lbl">Name of the show *</span>
        <input
          className="in"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Novi card show"
          maxLength={120}
        />
      </label>
      <label>
        <span className="lbl">Date *</span>
        <input className="in" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label>
        <span className="lbl">Place</span>
        <input className="in" value={place} onChange={(e) => setPlace(e.target.value)} maxLength={120} />
      </label>
      <div className="show-mode-row">
        <button className="btn" disabled={busy || !name.trim() || !date}>
          {save}
        </button>
        <button type="button" className="btn2" onClick={onCancel}>
          Cancel
        </button>
      </div>
      {error ? (
        <div role="alert" className="purchase-error">
          {error}
        </div>
      ) : null}
    </form>
  );
}
