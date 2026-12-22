// Settings › Users and roles: every real login. Only the approver can change a role; the server checks that too,
// and keeps at least one approver.

import { Avatar } from "../../lib/Avatar";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { changeRole, loadUsers, type Login, type Role } from "./usersApi";

const ROLES: Record<Role, string> = {
  approver: "Approver: can post, approve, reverse and lock in the books, and change roles",
  partner: "Partner: can enter everything as a draft; the approver posts it",
  accountant: "Accountant: can look at everything and download reports, but not change anything",
};

const shownName = (login: Login) => login.display_name || login.username;

export function UsersTab({ isApprover, say }: { isApprover: boolean; say: (text: string) => void }) {
  const users = useLoad(loadUsers);
  const save = useAction();

  if (!users.data) {
    return <section className="card set-card">{users.error || "Loading the logins…"}</section>;
  }
  const pick = (login: Login, role: Role) =>
    save.run(async () => {
      await changeRole(login.id, role);
      say(`${shownName(login)} is now ${role === "accountant" ? "an" : "a"} ${role}.`);
    }, users.reload);

  return (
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
          <select
            className="in set-select"
            value={login.role}
            disabled={!isApprover || save.busy}
            aria-label={`${shownName(login)}'s role`}
            onChange={(e) => pick(login, e.target.value as Role)}
          >
            <option value="approver">Approver</option>
            <option value="partner">Partner</option>
            <option value="accountant">Accountant</option>
          </select>
        </div>
      ))}
      {save.error ? (
        <div role="alert" className="set-error">
          {save.error}
        </div>
      ) : null}
      <ul className="set-roles">
        {Object.entries(ROLES).map(([key, text]) => (
          <li key={key}>{text}</li>
        ))}
      </ul>
      {!isApprover ? <div className="set-about">Only the approver can change roles.</div> : null}
    </section>
  );
}
