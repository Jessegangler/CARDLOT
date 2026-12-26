// Settings › My business: the business files its taxes another way from a day on (#514). Years before that day keep the
// answer they had, so a package downloaded again for an old year says the same.

import { useState, type FormEvent } from "react";
import { shortDate } from "../bookkeeping/format";
import { useAction } from "../bookkeeping/useLoad";
import { removeTaxChange, saveTaxChange, type TaxChange } from "./businessApi";
import { TAX_CHOICES } from "./taxChoices";

const words = (treatment: string) => TAX_CHOICES.find(([key]) => key === treatment)?.[1] ?? treatment;

export function TaxChanges(props: { changes: TaxChange[]; say: (text: string) => void; reload: () => void }) {
  const [adding, setAdding] = useState(false);
  const [day, setDay] = useState("");
  const [treatment, setTreatment] = useState("");
  const action = useAction();
  const run = (change: () => Promise<unknown>, said: string) =>
    void action.run(async () => {
      await change();
      setAdding(false);
      props.say(said);
    }, props.reload);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(() => saveTaxChange({ from_day: day, treatment }), "Saved. Earlier years keep how they were filed.");
  };

  return (
    <section className="card set-card" aria-label="A change in how it files">
      <div>
        <b>A change in how it files its taxes</b>
        <div className="set-about">
          Only for a change that is already settled with your accountant. CARDLOT files nothing for you. Years before
          the day you pick stay as they are.
        </div>
      </div>
      {props.changes.map((change) => (
        <div key={change.from_day} className="set-row">
          <div>
            From {shortDate(change.from_day)}
            <div className="set-about">{words(change.treatment)}</div>
          </div>
          <button
            className="btn2"
            disabled={action.busy}
            onClick={() => run(() => removeTaxChange(change.from_day), "Removed. What it was before goes on.")}
          >
            Remove
          </button>
        </div>
      ))}
      {adding ? (
        <form onSubmit={submit}>
          <p>
            <label>
              From{" "}
              <input className="in" type="date" required value={day} onChange={(event) => setDay(event.target.value)} />
            </label>
          </p>
          <p>
            <label>
              How it files from then on{" "}
              <select className="in" required value={treatment} onChange={(event) => setTreatment(event.target.value)}>
                <option value="">Pick one</option>
                {TAX_CHOICES.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </p>
          <button type="submit" className="btn" disabled={action.busy}>
            Save
          </button>{" "}
          <button type="button" className="btn2" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <button className="btn2" onClick={() => setAdding(true)}>
          It files another way from a later day
        </button>
      )}
      {action.error ? (
        <div role="alert" className="set-error">
          {action.error}
        </div>
      ) : null}
    </section>
  );
}
