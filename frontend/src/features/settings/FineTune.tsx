// Settings › Users and roles: ticking single permissions on or off for one person, on top of their role, or keeping the
// ticks as a role of the business's own (#583).

import { useState } from "react";
import { hasAll } from "../../lib/whoIsIn";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { PermissionTicks, TicksWindow } from "./PermissionTicks";
import { addRole, changeRole, loadPermissions, type Login, type Roles } from "./usersApi";

interface FineTuneProps {
  login: Login;
  name: string;
  roles: Roles;
  /** After saving, with what to say. */
  saved: (text: string) => void;
  close: () => void;
}

export function FineTune({ login, name, roles, saved, close }: FineTuneProps) {
  const current = useLoad(() => loadPermissions(login.id));
  const [changed, setChanged] = useState<ReadonlySet<string> | null>(null);
  const [roleName, setRoleName] = useState("");
  const save = useAction();

  const own = roles.business_roles.find(({ id }) => id === login.business_role_id);
  const ofRole = (own ?? roles.ready_made.find(({ role }) => role === login.role))?.permissions ?? [];
  const ticked = changed ?? new Set(current.data ?? []);
  const beyondMe = current.data !== null && !hasAll(current.data);
  const waits = save.busy || current.data === null || beyondMe;

  const saveTicks = () =>
    save.run(async () => {
      await changeRole(login.id, own ? { business_role_id: own.id } : { role: login.role }, {
        added: [...ticked].filter((each) => !ofRole.includes(each)),
        removed: ofRole.filter((each) => !ticked.has(each)),
      });
      saved(`Saved what ${name} can do.`);
    });
  const saveAsRole = () =>
    save.run(async () => {
      const role = await addRole({ name: roleName, started_from: login.role, permissions: [...ticked] });
      await changeRole(login.id, { business_role_id: role.id });
      saved(`Saved the role "${role.name}" and gave it to ${name}.`);
    });

  return (
    <TicksWindow title={`What ${name} can do`} error={save.error || current.error} close={close}>
      <div className="set-about">
        {beyondMe
          ? `${name} may do more than you, so you can't change this.`
          : `These ticks are for ${name} alone, and count from their next click. Picking another role for them clears the ticks.`}
      </div>
      {current.data ? (
        <PermissionTicks roles={roles} ticked={ticked} fromRole={ofRole} change={setChanged} />
      ) : (
        "Loading…"
      )}
      <div className="set-row-buttons">
        <button className="btn" disabled={waits || changed === null} onClick={() => void saveTicks()}>
          Save for {name}
        </button>
        <button className="btn2" onClick={close}>
          Cancel
        </button>
      </div>
      <div className="set-row">
        <input
          className="in"
          aria-label="Name of the new role"
          placeholder="Or save it as a new role, such as Packer"
          value={roleName}
          maxLength={60}
          disabled={beyondMe}
          onChange={(e) => setRoleName(e.target.value)}
        />
        <button className="btn2" disabled={waits || !roleName.trim()} onClick={() => void saveAsRole()}>
          Save as a role
        </button>
      </div>
    </TicksWindow>
  );
}
