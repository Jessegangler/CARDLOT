// Settings › Users and roles: hand CARDLOT over to another owner, and why to have a second one (#581).

import { useState } from "react";
import { useAction } from "../bookkeeping/useLoad";
import { handOver, shownName, type Person } from "./usersApi";

interface Props {
  me: number;
  people: Person[];
  /** The one who hands over has another role from then on. */
  done: () => void;
}

export function HandOver({ me, people, done }: Props) {
  const [to, setTo] = useState("");
  const [sure, setSure] = useState(false);
  const action = useAction();
  const active = people.filter((each) => !each.switched_off);
  const others = active.filter((each) => each.id !== me);
  const approvers = active.filter((each) => each.role === "approver");
  if (!approvers.some((each) => each.id === me)) return null;
  const chosen = others.find((each) => String(each.id) === to);

  return (
    <>
      {approvers.length === 1 ? (
        <div className="set-about">
          <b>You are the only approver.</b> Give someone you trust that role too. Otherwise nobody can help when you
          can&apos;t get in.
        </div>
      ) : null}
      {others.length ? (
        <div className="set-row">
          <div>
            <b>Hand CARDLOT over</b>
            <div className="set-about">Someone else becomes the approver, and you become a partner.</div>
          </div>
          <div className="set-row-buttons">
            <select
              className="in set-select"
              aria-label="Hand CARDLOT over to"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setSure(false);
              }}
            >
              <option value="">Pick a person</option>
              {others.map((each) => (
                <option key={each.id} value={each.id}>
                  {shownName(each)}
                </option>
              ))}
            </select>
            <button className="btn2" disabled={!chosen || sure} onClick={() => setSure(true)}>
              Hand over
            </button>
          </div>
        </div>
      ) : null}
      {chosen && sure ? (
        <div className="set-card" role="group" aria-label="Hand over for sure">
          <div>
            <b>Hand CARDLOT over to {shownName(chosen)}?</b>
            <div className="set-about">
              From then on {shownName(chosen)} posts, locks the books and decides who may do what. You can&apos;t take
              it back yourself: only they can. Invitations you sent stop working until they send them again. You both
              get an email if your addresses are in CARDLOT and it can send email.
            </div>
          </div>
          <div className="set-row-buttons">
            <button className="btn" disabled={action.busy} onClick={() => action.run(() => handOver(chosen.id), done)}>
              Yes, hand over
            </button>
            <button className="btn2" disabled={action.busy} onClick={() => setSure(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}
      {action.error ? (
        <div role="alert" className="set-error">
          {action.error}
        </div>
      ) : null}
    </>
  );
}
