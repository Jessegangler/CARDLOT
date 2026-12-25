// Settings › My business: the subjects sticky notes can be sorted by (#515). Only the approver changes them.

import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { addSubject, changeSubject, loadSubjects, orderSubjects, type NoteSubject } from "../home/noteSubjectsApi";

export function NoteSubjects({ isApprover }: { isApprover: boolean }) {
  const subjects = useLoad(loadSubjects);
  const change = useAction();
  const [name, setName] = useState("");
  const list = subjects.data ?? [];
  const run = (action: () => Promise<unknown>) => change.run(action, subjects.reload);

  const add = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await addSubject(name);
      setName("");
    });
  };
  const moveUp = (index: number) => {
    const ids = list.map((subject) => subject.id);
    [ids[index - 1], ids[index]] = [ids[index], ids[index - 1]];
    void run(() => orderSubjects(ids));
  };

  return (
    <section className="card set-card">
      <b>Sticky note subjects (optional, such as Shipping or Show prep)</b>
      {list.map((subject, index) => (
        <SubjectRow
          key={`${subject.id} ${subject.name}`}
          subject={subject}
          disabled={!isApprover || change.busy}
          first={index === 0}
          moveUp={() => moveUp(index)}
          save={(changes) => void run(() => changeSubject(subject.id, changes))}
        />
      ))}
      {isApprover ? (
        <form onSubmit={add}>
          <input
            className="in set-select"
            aria-label="New subject"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
          />{" "}
          <button className="btn" disabled={change.busy || !name.trim()}>
            Add subject
          </button>
        </form>
      ) : null}
      {change.error || subjects.error ? (
        <div role="alert" className="set-error">
          {change.error || subjects.error}
        </div>
      ) : null}
    </section>
  );
}

function SubjectRow(props: {
  subject: NoteSubject;
  disabled: boolean;
  first: boolean;
  moveUp: () => void;
  save: (changes: { name?: string; archived?: boolean }) => void;
}) {
  const { subject, disabled } = props;
  const [name, setName] = useState(subject.name);
  return (
    <div className="set-row">
      <input
        className="in"
        aria-label={`Name of ${subject.name}`}
        value={name}
        maxLength={40}
        disabled={disabled}
        onChange={(e) => setName(e.target.value)}
      />
      {name !== subject.name ? (
        <button className="btn" disabled={disabled} onClick={() => props.save({ name })}>
          Rename
        </button>
      ) : null}
      <button className="btn2" disabled={disabled || props.first} onClick={props.moveUp}>
        Move up
      </button>
      <button className="btn2" disabled={disabled} onClick={() => props.save({ archived: !subject.archived })}>
        {subject.archived ? "Bring back" : "Archive"}
      </button>
      {subject.archived ? <span>Archived: old notes keep it.</span> : null}
    </div>
  );
}
