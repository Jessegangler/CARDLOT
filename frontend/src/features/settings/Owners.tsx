// Settings › My business: who owns the business, and how much, from which day (#429). An owner is not a login: who
// signs in is under Users and roles. Only someone who may change the business settings sees it.

import { useState, type FormEvent } from "react";
import { allOwners, type Owner } from "../../lib/owners";
import { loadTeam } from "../../lib/team";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { shortDate } from "../bookkeeping/format";
import { editOwner, loadOwners, loadShares, removeShares, saveShares, type OwnerShares } from "./ownersApi";
import { emptyRow, equalShares, readRows, rowsFrom, type ShareRow } from "./ownersLogic";
import { loadUsers, type Login } from "./usersApi";

const dayWords = (day: string | null) => (day ? `From ${shortDate(day)}` : "Since the start");
const nameOf = (id: number) => allOwners().find((owner) => owner.id === id)?.name ?? "";

export function Owners({ say }: { say: (text: string) => void }) {
  const shares = useLoad(async () => {
    const [, loaded] = await Promise.all([loadOwners(), loadShares(), loadTeam().catch(() => null)]);
    return loaded;
  });
  const logins = useLoad(loadUsers);
  const [changing, setChanging] = useState(false);
  const removing = useAction();
  const problem = shares.error || removing.error;
  const saved = (text: string) => {
    setChanging(false);
    say(text);
    shares.reload();
  };
  const changes = shares.data?.changes ?? [];
  const closed = shares.data?.closed_through ?? null;

  return (
    <section className="card set-card" aria-label="Owners">
      <div>
        <b>Owners</b>
        <div className="set-about">
          The profit is split by these shares, and every owner gets their own accounts for money put in and taken out.
          An owner doesn't need a login, and a login doesn't make anyone an owner. CARDLOT never needs a Social Security
          number.
        </div>
      </div>
      {allOwners().map((owner) => (
        <OwnerRow key={`${owner.id} ${owner.name}`} owner={owner} logins={logins.data ?? []} saved={saved} />
      ))}
      {changes.map((change, at) => (
        <div key={change.from_day ?? ""} className="set-row">
          <div>
            {dayWords(change.from_day)}
            <div className="set-about">
              {change.shares.map((each) => `${nameOf(each.owner_id)} ${each.words}`).join(", ")}
            </div>
          </div>
          {at > 0 && !(closed && (change.from_day ?? "") <= closed) ? (
            <button
              className="btn2"
              disabled={removing.busy}
              onClick={() =>
                void removing.run(
                  () => removeShares(change.from_day),
                  () => saved("Removed. The shares from before it go on."),
                )
              }
            >
              Remove
            </button>
          ) : null}
        </div>
      ))}
      {!shares.data ? null : changing || !changes.length ? (
        <ChangeForm data={shares.data} saved={saved} close={changes.length ? () => setChanging(false) : null} />
      ) : (
        <button className="btn2" onClick={() => setChanging(true)}>
          Change the owners or their shares
        </button>
      )}
      {problem ? (
        <div role="alert" className="set-error">
          {problem}
        </div>
      ) : null}
    </section>
  );
}

function OwnerRow({ owner, logins, saved }: { owner: Owner; logins: Login[]; saved: (text: string) => void }) {
  const [name, setName] = useState(owner.name);
  const [login, setLogin] = useState(owner.user_id);
  const save = useAction();
  const changed = name.trim() !== owner.name || login !== owner.user_id;
  return (
    <div className="set-row">
      <div>
        <input
          className="in set-select"
          aria-label={`Name of ${owner.name}`}
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
        />{" "}
        <select
          className="in set-select"
          aria-label={`Login of ${owner.name}`}
          value={login ?? ""}
          onChange={(event) => setLogin(Number(event.target.value) || null)}
        >
          <option value="">No login</option>
          {logins.map((each) => (
            <option key={each.id} value={each.id}>
              Signs in as {each.display_name || each.username}
            </option>
          ))}
        </select>
        <div className="set-about">
          {owner.now ? "" : "Not an owner now. "}
          {owner.capital_account}, {owner.draws_account}
        </div>
        {save.error ? (
          <div role="alert" className="set-error">
            {save.error}
          </div>
        ) : null}
      </div>
      {changed ? (
        <button
          className="btn"
          disabled={save.busy || !name.trim()}
          onClick={() =>
            void save.run(
              () => editOwner(owner.id, name, login),
              () => saved("Saved."),
            )
          }
        >
          Save
        </button>
      ) : null}
    </div>
  );
}

function ChangeForm(props: { data: OwnerShares; saved: (text: string) => void; close: (() => void) | null }) {
  const { whole, changes } = props.data;
  const [day, setDay] = useState("");
  const [rows, setRows] = useState<ShareRow[]>(() => rowsFrom(changes.at(-1), whole, nameOf));
  const save = useAction();
  const first = changes.length === 0;
  const { shares, problem } = readRows(rows, whole);
  const change = (at: number, changed: Partial<ShareRow>) =>
    setRows(rows.map((row, index) => (index === at ? { ...row, ...changed } : row)));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save.run(
      () => saveShares(day || null, shares),
      () => props.saved("Owners saved."),
    );
  };

  return (
    <form onSubmit={submit}>
      <p>
        <label>
          <b>{first ? "When the business started (optional)" : "First day of the new shares"}</b>
          <br />
          <input className="in set-select" type="date" value={day} onChange={(event) => setDay(event.target.value)} />
        </label>
        <span className="set-about">
          {first
            ? " Left empty, the owners count for everything in the books."
            : " Profit from before this day keeps the shares it had. Leave out who is no owner from this day."}
        </span>
      </p>
      {rows.map((row, at) => (
        <p key={at}>
          <input
            className="in set-select"
            aria-label={`Owner ${at + 1}`}
            placeholder="Name"
            value={row.name}
            maxLength={60}
            disabled={row.owner_id !== null}
            onChange={(event) => change(at, { name: event.target.value })}
          />{" "}
          {rows.length > 1 ? (
            <>
              <input
                className="in set-select"
                aria-label={`Percentage of owner ${at + 1}`}
                placeholder="%"
                inputMode="decimal"
                value={row.percent}
                onChange={(event) => change(at, { percent: event.target.value, exact: null })}
              />{" "}
              <button type="button" className="btn2" onClick={() => setRows(rows.filter((_, index) => index !== at))}>
                Leave out
              </button>
            </>
          ) : (
            "owns 100%"
          )}
        </p>
      ))}
      <div className="set-row-buttons">
        <button type="button" className="btn2" onClick={() => setRows([...rows, emptyRow()])}>
          Add an owner
        </button>
        {rows.length > 1 && whole % rows.length === 0 ? (
          <button type="button" className="btn2" onClick={() => setRows(equalShares(rows, whole))}>
            Equal shares
          </button>
        ) : null}
        <button className="btn" disabled={Boolean(problem) || save.busy || (!first && !day)}>
          Save the owners
        </button>
        {props.close ? (
          <button type="button" className="btn2" onClick={props.close}>
            Cancel
          </button>
        ) : null}
      </div>
      {problem ? <div className="set-about">{problem}</div> : null}
      {save.error ? (
        <div role="alert" className="set-error">
          {save.error}
        </div>
      ) : null}
    </form>
  );
}
