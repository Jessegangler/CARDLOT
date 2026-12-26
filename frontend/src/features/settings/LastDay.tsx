// Settings › Users and roles: the day a login stops by itself, such as an accountant's (#435).

import { useState, type FormEvent } from "react";
import { shortDate } from "../bookkeeping/format";
import { useAction } from "../bookkeeping/useLoad";
import { setLastDay, shownName, type Person } from "./usersApi";

export function LastDay({ person, done }: { person: Person; done: (said: string) => void }) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(person.last_day ?? "");
  const save = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save.run(async () => {
      await setLastDay(person.id, day);
      setOpen(false);
      done(
        day ? `${shownName(person)} can sign in through ${shortDate(day)}.` : `${shownName(person)}'s login goes on.`,
      );
    });
  };

  if (!open) {
    return (
      <div className="set-about">
        {person.last_day ? `Login works through ${shortDate(person.last_day)} · ` : null}
        <button className="btn2" aria-label={`Last day of ${shownName(person)}'s login`} onClick={() => setOpen(true)}>
          {person.last_day ? "Change" : "Set a last day"}
        </button>
      </div>
    );
  }
  return (
    <form onSubmit={submit}>
      <label className="set-about">
        Last day of the login (empty: it goes on){" "}
        <input className="in" type="date" value={day} onChange={(event) => setDay(event.target.value)} />
      </label>{" "}
      <button className="btn" disabled={save.busy}>
        Save
      </button>{" "}
      <button className="btn2" type="button" onClick={() => setOpen(false)}>
        Not now
      </button>
      {save.error ? (
        <div role="alert" className="set-error">
          {save.error}
        </div>
      ) : null}
    </form>
  );
}
