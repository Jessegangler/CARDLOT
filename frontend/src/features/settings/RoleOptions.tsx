import { hasAll } from "../../lib/whoIsIn";
import type { RoleChoice } from "./usersApi";

/** The roles in a picker. One that can't be given yet, or may do more than you may, is grey. */
export function RoleOptions({ choices }: { choices: RoleChoice[] }) {
  return choices.map(({ value, name, permissions, available }) => (
    <option key={value} value={value} disabled={!available || !hasAll(permissions)}>
      {name}
      {available ? "" : " (not available yet)"}
    </option>
  ));
}
