// Settings › Users and roles: what is on Home for everyone with a role (#439). Only for who may change people.

import { useState } from "react";
import { BoxList } from "../home/BoxList";
import { STANDARD_LAYOUT, type LayoutKind } from "../home/homeBoxes";
import { loadRoleHomes, resetRoleHome, saveRoleHome, type RoleHome } from "../home/homeLayoutApi";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadRoles, ROLE_NAMES } from "./usersApi";
import { Toggle } from "./Toggle";

const KINDS: [LayoutKind, string][] = [
  ["desktop", "On a computer"],
  ["compact", "On a phone or tablet"],
];

export function HomeByRole({ say }: { say: (text: string) => void }) {
  const roles = useLoad(loadRoles);
  const homes = useLoad(loadRoleHomes);
  const saving = useAction();
  const [role, setRole] = useState("");
  const [kind, setKind] = useState<LayoutKind>("desktop");
  /** The role's Home as it is being changed, or null while it is as saved. */
  const [changed, setChanged] = useState<RoleHome | null>(null);

  const choices = [
    ...(roles.data?.ready_made ?? []).map((each) => ({
      ...each,
      key: each.role as string,
      name: ROLE_NAMES[each.role],
    })),
    ...(roles.data?.business_roles ?? []).map((each) => ({ ...each, key: String(each.id) })),
  ];
  const picked = choices.find(({ key }) => key === role);
  const saved = homes.data?.find((home) => home.role === role);
  const home = changed ?? saved ?? { role, layout: STANDARD_LAYOUT, is_locked: false };
  const problem = saving.error || roles.error || homes.error;

  const send = (action: () => Promise<unknown>) =>
    saving.run(async () => {
      await action();
      setChanged(null);
      say(`Home of ${picked?.name} saved. They see it the next time they open CARDLOT.`);
    }, homes.reload);

  return (
    <section className="card set-card" aria-label="Home for each role">
      <div>
        <b>Home for each role</b>
        <div className="set-about">
          Which boxes people see on Home. They can change it for themselves, unless you lock it. A box a role may not
          see is not on the list.
        </div>
      </div>
      <select
        className="in set-select"
        aria-label="Role"
        value={role}
        onChange={(event) => {
          setRole(event.target.value);
          setChanged(null);
        }}
      >
        <option value="">Pick a role</option>
        {choices.map(({ key, name }) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
      {picked && homes.data ? (
        <>
          <div className="set-row-buttons" role="group" aria-label="Where">
            {KINDS.map(([each, name]) => (
              <button key={each} className="btn2" aria-pressed={kind === each} onClick={() => setKind(each)}>
                {name}
              </button>
            ))}
          </div>
          <BoxList
            layout={home.layout}
            kind={kind}
            may={(permission) => picked.permissions.includes(permission)}
            change={(layout) => setChanged({ ...home, layout })}
          />
          <div className="set-row">
            <div>Lock it: they can&apos;t change it for themselves</div>
            <Toggle
              on={home.is_locked}
              label="Lock it"
              flip={() => setChanged({ ...home, is_locked: !home.is_locked })}
            />
          </div>
          <div className="set-row-buttons">
            <button className="btn" disabled={!changed || saving.busy} onClick={() => send(() => saveRoleHome(home))}>
              Save
            </button>
            <button className="btn2" disabled={!saved || saving.busy} onClick={() => send(() => resetRoleHome(role))}>
              Back to standard
            </button>
          </div>
        </>
      ) : null}
      {problem ? (
        <div role="alert" className="set-error">
          {problem}
        </div>
      ) : null}
    </section>
  );
}
