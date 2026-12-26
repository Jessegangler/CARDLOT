// "Which partner paid": the same box on every form where money can come out of an owner's own pocket.

import { currentOwners, ownerName, ownerWord } from "../../../lib/owners";

/** Nothing to pick with one owner: the forms start with that one. */
export function WhichOwner({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  const owners = currentOwners();
  if (owners.length === 1) return null;
  return (
    <label>
      <span className="lbl">Which {ownerWord()} paid *</span>
      <OwnerSelect value={value} onChange={onChange} />
    </label>
  );
}

/** Just the list. An owner who left stays in it while an older entry is theirs. */
export function OwnerSelect(props: { value: string; onChange: (key: string) => void; label?: string }) {
  const owners = currentOwners();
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
