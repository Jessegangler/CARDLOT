// Settings › Users and roles: every login, picking someone's role, and for who adds people also inviting, switching off
// and handing over (#581), fine-tuning a role for one person (FineTune.tsx) and the business's own roles (OwnRoles.tsx).
// The server checks every change too, and keeps at least one approver (backend/cardlot/services/roles.py and people.py).

import { Fragment, useState } from "react";
import { uses } from "../../lib/features";
import { loadTeam } from "../../lib/team";
import { can } from "../../lib/whoIsIn";
import { openAgain, startSeeingAs, type Role } from "../../app/session";
import { Avatar } from "../../lib/Avatar";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { when } from "./backupTimes";
import { FineTune } from "./FineTune";
import { HandOver } from "./HandOver";
import { Invitations } from "./Invitations";
import { LastDay } from "./LastDay";
import { OwnRoles } from "./OwnRoles";
import { RoleOptions } from "./RoleOptions";
import { SwitchOff } from "./SwitchOff";
import {
  changeRole,
  givenRole,
  loadPeople,
  loadRoles,
  loadUsers,
  ROLE_NAMES,
  shownName,
  switchOn,
  type Login,
  type Person,
  type RoleChoice,
} from "./usersApi";

const ABOUT: Record<Role, string> = {
  approver: "can post, approve, reverse and lock in the books, and change roles",
  partner: "can enter everything as a draft; the approver posts it",
  manager: "runs the cards, the sales and the buying, without the bank and bookkeeping",
  seller: "sells, runs shows and takes payments, without seeing what cards cost",
  // Read when shown: with eBay turned off (#492) it isn't named.
  get lister() {
    const lists = uses("ebay") ? " and lists them on eBay" : "";
    return `adds details and photos to cards${lists}, without seeing what they cost`;
  },
  helper: "can look at cards and the calendar, but not change anything",
  accountant: "can look at everything and download reports, but not change anything",
};
/** Shown to everyone. The others are for who gives them. */
const FIRST_ROLES: Role[] = ["approver", "partner", "accountant"];

/** What a login's picker shows: a ready-made role, or the business's own by its number. */
const valueOf = (login: Login) => (login.business_role_id === null ? login.role : String(login.business_role_id));

const about = (person: Person) =>
  person.last_sign_in_at ? `last sign-in ${when(person.last_sign_in_at)}` : "never signed in";

export function UsersTab({ me, say }: { me: number; say: (text: string) => void }) {
  const mayChange = can("people");
  const people = useLoad(async () => {
    if (!mayChange) return null;
    // Who has a board on Home follows the logins, also right after a change here.
    const [loaded] = await Promise.all([loadPeople(), loadTeam().catch(() => null)]);
    return loaded;
  });
  const users = useLoad(async (): Promise<Login[] | null> => (mayChange ? null : loadUsers()));
  const roles = useLoad(async () => (mayChange ? loadRoles() : null));
  const save = useAction();
  const [fineTuning, setFineTuning] = useState<Login | null>(null);
  const [switchingOff, setSwitchingOff] = useState<number | null>(null);

  const logins: (Login | Person)[] | null = people.data?.people ?? users.data;
  if (!logins) {
    return <section className="card set-card">{people.error || users.error || "Loading the logins…"}</section>;
  }
  const choices: RoleChoice[] = [
    ...(roles.data?.ready_made ?? []).map((each) => ({ ...each, value: each.role, name: ROLE_NAMES[each.role] })),
    ...(roles.data?.business_roles ?? []).map((each) => ({ ...each, value: String(each.id) })),
  ];
  const pick = (login: Login, { value, name }: RoleChoice) =>
    save.run(async () => {
      await changeRole(login.id, givenRole(value));
      say(
        `${shownName(login)} is now ${/^[aeiou]/i.test(name) ? "an" : "a"} ${value in ROLE_NAMES ? name.toLowerCase() : name}.`,
      );
    }, people.reload);
  const turnOn = (person: Person) =>
    save.run(async () => {
      await switchOn(person.id);
      say(`${shownName(person)} can sign in again.`);
    }, people.reload);
  const reloadBoth = () => {
    people.reload();
    roles.reload();
  };
  const described = roles.data?.ready_made.map(({ role }) => role) ?? FIRST_ROLES;
  const isLater = (role: Role) => choices.some(({ value, available }) => value === role && !available);

  return (
    <>
      <section className="card set-card">
        {logins.map((login) => {
          const person = "switched_off" in login ? login : null;
          return (
            <Fragment key={login.id}>
              <div className="set-row">
                <div className="set-user">
                  <Avatar name={shownName(login)} url={login.picture_url} className="set-avatar" />
                  <div>
                    <b>{shownName(login)}</b>
                    {person ? (person.switched_off ? " · Switched off" : " · Active") : null}
                    <div className="set-about">
                      Signs in as {login.username}
                      {person ? ` · ${about(person)}` : null}
                    </div>
                    {person && !person.switched_off && login.id !== me && login.role !== "approver" ? (
                      <LastDay
                        person={person}
                        done={(said) => {
                          say(said);
                          people.reload();
                        }}
                      />
                    ) : null}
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
                  {people.data?.can_see_as && person && !person.switched_off && login.id !== me ? (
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
                      <RoleOptions choices={choices} />
                    ) : (
                      <option value={valueOf(login)}>{login.business_role ?? ROLE_NAMES[login.role]}</option>
                    )}
                  </select>
                  {person && login.id !== me ? (
                    <button
                      className="btn2"
                      disabled={save.busy}
                      aria-label={`Switch ${person.switched_off ? "on" : "off"} ${shownName(login)}`}
                      onClick={() => (person.switched_off ? turnOn(person) : setSwitchingOff(person.id))}
                    >
                      {person.switched_off ? "Switch on" : "Switch off"}
                    </button>
                  ) : null}
                </div>
              </div>
              {person && people.data && switchingOff === person.id && !person.switched_off ? (
                <SwitchOff
                  person={person}
                  people={people.data.people}
                  close={() => setSwitchingOff(null)}
                  done={() => {
                    setSwitchingOff(null);
                    say(`${shownName(person)} is switched off.`);
                    people.reload();
                  }}
                />
              ) : null}
            </Fragment>
          );
        })}
        {save.error || roles.error ? (
          <div role="alert" className="set-error">
            {save.error || roles.error}
          </div>
        ) : null}
        {people.data ? (
          <>
            <Invitations invitations={people.data.invitations} choices={choices} reload={people.reload} say={say} />
            <HandOver me={me} people={people.data.people} done={() => window.location.reload()} />
          </>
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
