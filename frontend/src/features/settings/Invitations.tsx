// Settings › Users and roles: invite someone, and the invitations that wait for an answer (#581).

import { useState, type FormEvent } from "react";
import { shortDate } from "../bookkeeping/format";
import { useAction } from "../bookkeeping/useLoad";
import { when } from "./backupTimes";
import { RoleOptions } from "./RoleOptions";
import {
  cancelInvitation,
  givenRole,
  invite,
  ROLE_NAMES,
  sendInvitationAgain,
  type Invitation,
  type RoleChoice,
  type SentInvitation,
} from "./usersApi";

const FIRST_CHOICE = "partner";
/** An address that only the computer CARDLOT runs on can open. */
const ONLY_HERE = /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/;

interface Props {
  invitations: Invitation[];
  choices: RoleChoice[];
  reload: () => void;
  say: (text: string) => void;
}

export function Invitations({ invitations, choices, reload, say }: Props) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState(FIRST_CHOICE);
  const [lastDay, setLastDay] = useState("");
  const [toPassOn, setToPassOn] = useState<{ name: string; link: string } | null>(null);
  const action = useAction();

  const sent = ({ invitation, link }: SentInvitation) => {
    setToPassOn(link ? { name: invitation.name, link } : null);
    if (!link) say(`Invitation sent to ${invitation.email}.`);
  };
  const send = (event: FormEvent) => {
    event.preventDefault();
    void action.run(async () => {
      sent(await invite(name, email, givenRole(role), lastDay));
      setOpen(false);
      setName("");
      setEmail("");
      setRole(FIRST_CHOICE);
      setLastDay("");
    }, reload);
  };
  const sendAgain = (id: number) => action.run(async () => sent(await sendInvitationAgain(id)), reload);
  const cancel = (id: number) =>
    action.run(async () => {
      await cancelInvitation(id);
      setToPassOn(null);
      say("Invitation cancelled. Its link doesn't work any more.");
    }, reload);

  return (
    <>
      {invitations.map((each) => (
        <div key={each.id} className="set-row">
          <div>
            <b>{each.name}</b> · {each.works ? "Invited" : "Invitation ended"}
            <div className="set-about">
              {each.email} · {each.business_role ?? ROLE_NAMES[each.role]}
              {each.last_day ? ` · login through ${shortDate(each.last_day)}` : ""}
              {each.works ? ` · the link works until ${when(each.works_until)}` : " · send it again for a new link"}
            </div>
          </div>
          <div className="set-row-buttons">
            <button
              className="btn2"
              disabled={action.busy}
              aria-label={`Send ${each.name}'s invitation again`}
              onClick={() => sendAgain(each.id)}
            >
              Send again
            </button>
            <button
              className="btn2"
              disabled={action.busy}
              aria-label={`Cancel ${each.name}'s invitation`}
              onClick={() => cancel(each.id)}
            >
              Cancel
            </button>
          </div>
        </div>
      ))}
      {toPassOn ? (
        <div role="status">
          <label>
            <span className="lbl">
              CARDLOT couldn&apos;t email it. Copy this link and send it to {toPassOn.name} yourself
            </span>
            <input className="in" readOnly value={toPassOn.link} onFocus={(e) => e.target.select()} />
          </label>
          <div className="set-about">
            It works once, for 7 days, and is shown only now. Give it to nobody else.
            {ONLY_HERE.test(toPassOn.link)
              ? " It only opens on the computer that runs CARDLOT, until CARDLOT is online."
              : null}
          </div>
        </div>
      ) : null}
      {open ? (
        <form onSubmit={send} className="set-card">
          <div className="set-fields">
            <label>
              <span className="lbl">Their name</span>
              <input className="in" required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              <span className="lbl">Their email address</span>
              <input className="in" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>
              <span className="lbl">Their role</span>
              <select className="in" value={role} onChange={(e) => setRole(e.target.value)}>
                <RoleOptions choices={choices} />
              </select>
            </label>
            <label>
              <span className="lbl">Last day of their login (empty: it goes on)</span>
              <input className="in" type="date" value={lastDay} onChange={(e) => setLastDay(e.target.value)} />
            </label>
          </div>
          <div className="set-row-buttons">
            <button className="btn" disabled={action.busy}>
              {action.busy ? "Sending…" : "Send invitation"}
            </button>
            <button className="btn2" type="button" onClick={() => setOpen(false)}>
              Not now
            </button>
          </div>
        </form>
      ) : (
        <div>
          <button className="btn" disabled={!choices.length} onClick={() => setOpen(true)}>
            Invite someone
          </button>
        </div>
      )}
      {action.error ? (
        <div role="alert" className="set-error">
          {action.error}
        </div>
      ) : null}
    </>
  );
}
