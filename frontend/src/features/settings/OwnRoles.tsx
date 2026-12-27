// Settings › Users and roles: the roles the business made itself (#583). Changing one counts at once for everybody who
// has it. Only someone who may change roles sees this.

import { useState } from "react";
import type { Role } from "../../app/session";
import { hasAll } from "../../lib/whoIsIn";
import { useAction } from "../bookkeeping/useLoad";
import { PermissionTicks, TicksWindow } from "./PermissionTicks";
import { addRole, deleteRole, ROLE_NAMES, saveRole, type BusinessRole, type Roles } from "./usersApi";

interface OwnRolesProps {
  roles: Roles;
  say: (text: string) => void;
  reload: () => void;
}

export function OwnRoles({ roles, say, reload }: OwnRolesProps) {
  /** The role in the window, or "new". */
  const [open, setOpen] = useState<BusinessRole | "new" | null>(null);
  const remove = useAction();
  const drop = (role: BusinessRole) =>
    remove.run(async () => {
      await deleteRole(role.id);
      say(`Deleted the role "${role.name}".`);
    }, reload);

  return (
    <section className="card set-card" aria-label="Your own roles">
      <div>
        <b>Your own roles</b>
        <div className="set-about">For a job that none of the ready-made roles fits.</div>
      </div>
      {roles.business_roles.map((role) => (
        <div key={role.id} className="set-row">
          <div>
            {role.name}
            <div className="set-about">Made from {ROLE_NAMES[role.started_from]}</div>
          </div>
          <div className="set-row-buttons">
            <button
              className="btn2"
              aria-label={`Change ${role.name}`}
              disabled={!hasAll(role.permissions)}
              onClick={() => setOpen(role)}
            >
              Change
            </button>
            <button
              className="btn2"
              aria-label={`Delete ${role.name}`}
              disabled={remove.busy}
              onClick={() => void drop(role)}
            >
              Delete
            </button>
          </div>
        </div>
      ))}
      {remove.error ? (
        <div role="alert" className="set-error">
          {remove.error}
        </div>
      ) : null}
      <div>
        <button className="btn2" onClick={() => setOpen("new")}>
          New role
        </button>
      </div>
      {open ? (
        <RoleWindow
          roles={roles}
          role={open === "new" ? null : open}
          saved={(text) => {
            setOpen(null);
            say(text);
            reload();
          }}
          close={() => setOpen(null)}
        />
      ) : null}
    </section>
  );
}

function RoleWindow(props: {
  roles: Roles;
  role: BusinessRole | null;
  saved: (text: string) => void;
  close: () => void;
}) {
  const { roles, role, saved, close } = props;
  // The approver can do everything, so no role is made from it.
  const starts = roles.ready_made.filter((each) => each.available && each.role !== "approver");
  const [name, setName] = useState(role?.name ?? "");
  const [startedFrom, setStartedFrom] = useState<Role>(role?.started_from ?? starts[0]?.role ?? "partner");
  const ofStart = (start: Role) => (starts.find((each) => each.role === start)?.permissions ?? []).filter(isMine);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set(role?.permissions ?? ofStart(startedFrom)));
  const save = useAction();

  const saveIt = () =>
    save.run(async () => {
      const body = { name, started_from: startedFrom, permissions: [...ticked] };
      const { name: savedName } = await (role ? saveRole(role.id, body) : addRole(body));
      saved(`Saved the role "${savedName}".`);
    });

  return (
    <TicksWindow title={role ? `The role ${role.name}` : "A new role"} error={save.error} close={close}>
      {role ? <div className="set-about">This changes at once for everybody who has the role.</div> : null}
      <div className="set-fields">
        <label>
          <span className="lbl">Name</span>
          <input className="in" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        </label>
        {role ? null : (
          <label>
            <span className="lbl">Start from</span>
            <select
              className="in"
              value={startedFrom}
              onChange={(e) => {
                const start = e.target.value as Role;
                setStartedFrom(start);
                setTicked(new Set(ofStart(start)));
              }}
            >
              {starts.map((each) => (
                <option key={each.role} value={each.role}>
                  {ROLE_NAMES[each.role]}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <PermissionTicks roles={roles} ticked={ticked} change={setTicked} />
      <div className="set-row-buttons">
        <button className="btn" disabled={save.busy || !name.trim()} onClick={() => void saveIt()}>
          Save role
        </button>
        <button className="btn2" onClick={close}>
          Cancel
        </button>
      </div>
    </TicksWindow>
  );
}

const isMine = (permission: string) => hasAll([permission]);
