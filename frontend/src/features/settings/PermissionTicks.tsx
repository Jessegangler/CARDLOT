// The list of what someone may do, with a tick for each line: for one person (FineTune.tsx) or a role (OwnRoles.tsx).
// The server checks every line again (backend/cardlot/services/roles.py).

import type { ReactNode } from "react";
import { Overlay } from "../../lib/Overlay";
import { useEscapeToClose } from "../../lib/useEscape";
import { hasAll } from "../../lib/whoIsIn";
import type { Roles } from "./usersApi";

/** What nobody can lose while CARDLOT doesn't hide figures from anyone (#582). */
const FIGURES = ["see_cost", "see_books"];

const areHidden = (roles: Roles) => roles.ready_made.every(({ available }) => available);

/** Why this line can't be changed, or null when it can. */
function lockedBecause(roles: Roles, permission: string, isTicked: boolean): string | null {
  if (!hasAll([permission])) return "you don't have this yourself";
  if (isTicked && FIGURES.includes(permission) && !areHidden(roles)) return "can't be taken away yet";
  return null;
}

export function PermissionTicks(props: {
  roles: Roles;
  ticked: ReadonlySet<string>;
  /** What their role has, to show which lines differ from it. */
  fromRole?: readonly string[];
  change: (ticked: ReadonlySet<string>) => void;
}) {
  const { roles, ticked, fromRole, change } = props;
  const flip = (permission: string) => {
    const next = new Set(ticked);
    if (!next.delete(permission)) next.add(permission);
    change(next);
  };
  return (
    <ul className="set-ticks">
      {roles.permissions.map(({ permission, words }) => {
        const isTicked = ticked.has(permission);
        const locked = lockedBecause(roles, permission, isTicked);
        const differs = fromRole !== undefined && fromRole.includes(permission) !== isTicked;
        return (
          <li key={permission}>
            <label>
              <input type="checkbox" checked={isTicked} disabled={locked !== null} onChange={() => flip(permission)} />
              <span>
                {words.charAt(0).toUpperCase() + words.slice(1)}
                {differs ? <b> · {isTicked ? "added" : "taken away"}</b> : null}
                {locked ? <span className="set-about"> · {locked}</span> : null}
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}

/** The window both lists are in. */
export function TicksWindow(props: { title: string; error: string; close: () => void; children: ReactNode }) {
  useEscapeToClose(props.close);
  return (
    <Overlay label={props.title}>
      <div className="card set-card set-ticks-window">
        <h2 className="h2">{props.title}</h2>
        {props.children}
        {props.error ? (
          <div role="alert" className="set-error">
            {props.error}
          </div>
        ) : null}
      </div>
    </Overlay>
  );
}
