// "Which partner paid": the same box on every form where money can come out of an owner's own pocket.

import { currentOwners, currentWorkers, ownerName, ownerWord } from "../../../lib/owners";

interface WhoProps {
  value: string;
  onChange: (key: string) => void;
  /** The workers can be picked too (#434). */
  orWorker?: boolean;
}

/** Nothing to pick with one owner: the forms start with that one. */
export function WhichOwner({ value, onChange, orWorker }: WhoProps) {
  const workers = orWorker ? currentWorkers() : [];
  if (currentOwners().length + workers.length === 1) return null;
  return (
    <label>
      <span className="lbl">{workers.length ? "Who paid" : `Which ${ownerWord()} paid`} *</span>
      <OwnerSelect value={value} onChange={onChange} orWorker={orWorker} />
    </label>
  );
}

/** Just the list. An owner who left stays in it while an older entry is theirs. */
export function OwnerSelect(props: WhoProps & { label?: string }) {
  const owners = [...currentOwners(), ...(props.orWorker ? currentWorkers() : [])];
  const known = owners.some((owner) => owner.key === props.value);
  return (
    <select
      className="in"
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
    >
      {known ? null : <option value={props.value}>{props.value ? ownerName(props.value) : "Pick one"}</option>}
      {owners.map((owner) => (
        <option key={owner.key} value={owner.key}>
          {owner.name}
        </option>
      ))}
    </select>
  );
}
