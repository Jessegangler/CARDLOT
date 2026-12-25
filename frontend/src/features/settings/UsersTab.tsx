// Settings › Users and roles: every real login, picking someone's role, fine-tuning it for one person (FineTune.tsx) and
// the business's own roles (OwnRoles.tsx). The server checks every change too, and keeps
// at least one approver (backend/cardlot/services/roles.py).

import { useState } from "react";
import { can, hasAll } from "../../lib/whoIsIn";
import { openAgain, startSeeingAs, type Role } from "../../app/session";
import { Avatar } from "../../lib/Avatar";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { FineTune } from "./FineTune";
import { OwnRoles } from "./OwnRoles";
import { changeRole, loadRoles, loadUsers, ROLE_NAMES, type Login } from "./usersApi";

const ABOUT: Record<Role, string> = {
  approver: "can post, approve, reverse and lock in the books, and change roles",
  partner: "can enter everything as a draft; the approver posts it",
  manager: "runs the cards, the sales and the buying, without the bank and bookkeeping",
  seller: "sells, runs shows and takes payments, without seeing what cards cost",
  lister: "adds details and photos to cards and lists them on eBay, without seeing what they cost",
  helper: "can look at cards and the calendar, but not change anything",
  accountant: "can look at everything and download reports, but not change anything",
};
/** Shown to everyone. The others are for who gives them. */
const FIRST_ROLES: Role[] = ["approver", "partner", "accountant"];

const shownName = (login: Login) => login.display_name || login.username;
/** What a login's picker shows: a ready-made role, or the business's own by its number. */
const valueOf = (login: Login) => (login.business_role_id === null ? login.role : String(login.business_role_id));

interface Choice {
  value: string;
  name: string;
  permissions: string[];
  available: boolean;
}

export function UsersTab({ me, say }: { me: number; say: (text: string) => void }) {
  const mayChange = can("people");
  const users = useLoad(loadUsers);
  const roles = useLoad(async () => (mayChange ? loadRoles() : null));
  const save = useAction();
  const [fineTuning, setFineTuning] = useState<Login | null>(null);

  if (!users.data) {
    return <section className="card set-card">{users.error || "Loading the logins…"}</section>;
  }
  const choices: Choice[] = [
    ...(roles.data?.ready_made ?? []).map((each) => ({ ...each, value: each.role, name: ROLE_NAMES[each.role] })),
    ...(roles.data?.business_roles ?? []).map((each) => ({ ...each, value: String(each.id) })),
  ];
  const pick = (login: Login, { value, name }: Choice) =>
    save.run(async () => {
      await changeRole(login.id, value in ROLE_NAMES ? { role: value as Role } : { business_role_id: Number(value) });
      say(
        `${shownName(login)} is now ${/^[aeiou]/i.test(name) ? "an" : "a"} ${value in ROLE_NAMES ? name.toLowerCase() : name}.`,
      );
    }, users.reload);
  const reloadBoth = () => {
    users.reload();
    roles.reload();
  };
  const described = roles.data?.ready_made.map(({ role }) => role) ?? FIRST_ROLES;
  const isLater = (role: Role) => choices.some(({ value, available }) => value === role && !available);

  return (
    <>
      <section className="card set-card">
        {users.data.map((login) => (
          <div key={login.id} className="set-row">
            <div className="set-user">
              <Avatar name={shownName(login)} url={login.picture_url} className="set-avatar" />
              <div>
                <b>{shownName(login)}</b>
                <div className="set-about">Signs in as {login.username}</div>
              </div>
            </div>
            <div className="set-row-buttons">
              {roles.data && login.id !== me && login.role !== "approver" ? (
                <button
                  className="btn2"
                  aria-label={`Fine-tune what ${shownName(login)} can do`}
                  onClick={() => setFineTuning(login)}
                >
                  Fine-tune
                </button>
              ) : null}
              {roles.data && login.id !== me ? (
                <button
                  className="btn2"
                  aria-label={`See CARDLOT as ${shownName(login)}`}
                  disabled={save.busy}
                  onClick={() => void save.run(() => startSeeingAs(login.id), openAgain)}
                >
                  See as
                </button>
              ) : null}
              <select
                className="in set-select"
                value={valueOf(login)}
                disabled={!roles.data || save.busy || login.id === me}
                title={mayChange && login.id === me ? "Nobody can change their own role." : undefined}
                aria-label={`${shownName(login)}'s role`}
                onChange={(e) => {
                  const picked = choices.find(({ value }) => value === e.target.value);
                  if (picked) void pick(login, picked);
                }}
              >
                {choices.length ? (
                  choices.map((choice) => (
                    <option
                      key={choice.value}
                      value={choice.value}
                      disabled={!choice.available || !hasAll(choice.permissions)}
                    >
                      {choice.name}
                      {choice.available ? "" : " (not available yet)"}
                    </option>
                  ))
                ) : (
                  <option value={valueOf(login)}>{login.business_role ?? ROLE_NAMES[login.role]}</option>
                )}
              </select>
            </div>
          </div>
        ))}
        {save.error || roles.error ? (
          <div role="alert" className="set-error">
            {save.error || roles.error}
          </div>
        ) : null}
        <ul className="set-roles">
          {described.map((role) => (
            <li key={role}>
              {ROLE_NAMES[role]}: {ABOUT[role]}
              {isLater(role) ? <b> · Not available yet</b> : null}
            </li>
          ))}
        </ul>
        {described.some(isLater) ? (
          <div className="set-about">
            A role that is not available yet can&apos;t be given: CARDLOT doesn&apos;t hide what cards cost, profit and
            bank figures from anyone so far, and these roles may not see all of them.
          </div>
        ) : null}
        {mayChange ? (
          <div className="set-about">
            &quot;See as&quot; shows CARDLOT the way that person sees it. You can only look: nothing can be saved until
            you go back, also not in your other tabs.
          </div>
        ) : null}
        {mayChange ? null : <div className="set-about">Only the approver can change roles.</div>}
      </section>
      {roles.data ? <OwnRoles roles={roles.data} say={say} reload={reloadBoth} /> : null}
      {roles.data && fineTuning ? (
        <FineTune
          login={fineTuning}
          name={shownName(fineTuning)}
          roles={roles.data}
          saved={(text) => {
            setFineTuning(null);
            say(text);
            reloadBoth();
          }}
          close={() => setFineTuning(null)}
        />
      ) : null}
    </>
  );
}
