// Settings › My business (#428): the names and contact details that reports and invoices print. Only the approver
// changes them.

import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadBusiness, saveBusiness, type Business } from "./businessApi";

const BOXES: [keyof Business, string, number][] = [
  ["legal_name", "Legal name (printed on reports)", 120],
  ["display_name", "Name to show (printed on invoices)", 120],
  ["address", "Address", 255],
  ["phone", "Phone", 40],
  ["email", "Email", 120],
];

export function BusinessTab({ isApprover, say }: { isApprover: boolean; say: (text: string) => void }) {
  const business = useLoad(loadBusiness);
  if (!business.data) {
    return <section className="card set-card">{business.error || "Loading your business details…"}</section>;
  }
  return <BusinessForm saved={business.data} isApprover={isApprover} say={say} reload={business.reload} />;
}

function BusinessForm(props: {
  saved: Business;
  isApprover: boolean;
  say: (text: string) => void;
  reload: () => void;
}) {
  const [details, setDetails] = useState(props.saved);
  const save = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save.run(async () => {
      setDetails(await saveBusiness(details));
      props.say("Saved. New reports and invoices use these.");
    }, props.reload);
  };

  return (
    <section className="card set-card">
      <form onSubmit={submit}>
        {BOXES.map(([key, label, longest]) => (
          <p key={key}>
            <label>
              <b>{label}</b>
              <br />
              <input
                value={details[key]}
                maxLength={longest}
                disabled={!props.isApprover}
                onChange={(event) => setDetails({ ...details, [key]: event.target.value })}
              />
            </label>
          </p>
        ))}
        <div className="set-about">
          {props.isApprover
            ? "Changing a name affects reports and invoices made from now on. The books stay as they are."
            : "Only the approver can change these."}
        </div>
        {props.isApprover ? (
          <button type="submit" className="btn" disabled={save.busy}>
            Save
          </button>
        ) : null}
        {save.error ? (
          <div role="alert" className="set-error">
            {save.error}
          </div>
        ) : null}
      </form>
    </section>
  );
}
