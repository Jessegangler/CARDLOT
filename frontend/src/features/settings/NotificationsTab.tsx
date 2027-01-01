// Settings › Notification settings: which notices under the bell each person sees. Saved per person on the server;
// warnings nobody may switch off are locked. The most urgent ones also come by email, to who wants that (#364).

import { ConnectionNote } from "../../lib/ConnectionNote";
import { usesFor } from "../../lib/features";
import { NotConnected } from "../../lib/NotConnected";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { AlertAddress } from "./AlertAddress";
import { EmailHours } from "./EmailHours";
import { loadAlertEmails, saveAlertEmails, saveEmailTimes, sendAlertCode, confirmAlertCode } from "./alertEmailsApi";
import { Toggle } from "./Toggle";
import { loadNoticeKinds, saveNoticeKinds, type NoticeKind } from "./usersApi";

export function NotificationsTab({ say }: { say: (text: string) => void }) {
  const kinds = useLoad(loadNoticeKinds);
  const emails = useLoad(loadAlertEmails);
  const save = useAction();

  if (!kinds.data || !emails.data) {
    return (
      <section className="card set-card">
        {kinds.error || emails.error || "Loading your notification settings…"}
      </section>
    );
  }
  const flip = (row: NoticeKind) =>
    save.run(async () => {
      await saveNoticeKinds([{ kind: row.kind, shown: !row.shown }]);
      say(row.shown ? `"${row.label}" is off for you.` : `"${row.label}" is on again.`);
    }, kinds.reload);

  const byEmail = emails.data;
  const flipEmail = (row: NoticeKind) =>
    save.run(async () => {
      const wanted = !byEmail.kinds[row.kind];
      await saveAlertEmails({ [row.kind]: wanted });
      say(wanted ? `You get an email: "${row.label}".` : `No more email: "${row.label}".`);
    }, emails.reload);

  return (
    <section className="card set-card">
      <ConnectionNote to="ebay" what="Once you are, the bell rings for eBay too, such as when a card sells." />
      <AlertAddress
        emails={byEmail}
        sendCode={sendAlertCode}
        confirm={confirmAlertCode}
        confirmed={() => {
          say("Your address is confirmed.");
          emails.reload();
        }}
      />
      <EmailHours
        times={byEmail.times}
        busy={save.busy}
        change={(times) => save.run(() => saveEmailTimes(times), emails.reload)}
      />
      <table className="set-table">
        <thead>
          <tr>
            <th>Tell me about</th>
            <th>In the app</th>
            <th>Email right away</th>
          </tr>
        </thead>
        <tbody>
          {kinds.data.kinds
            .filter((row) => usesFor(row.kind))
            .map((row) => (
              <tr key={row.kind}>
                <td>
                  <b>{row.label}</b>
                  {row.locked ? <div className="set-about">Always on: the books need someone to act on it.</div> : null}
                </td>
                <td>
                  {row.locked ? (
                    <Toggle on label={`${row.label}: always on`} flip={() => undefined} disabled />
                  ) : (
                    <Toggle on={row.shown} label={row.label} flip={() => flip(row)} disabled={save.busy} />
                  )}
                </td>
                <td>
                  {row.kind in byEmail.kinds ? (
                    <Toggle
                      on={byEmail.kinds[row.kind]}
                      label={`${row.label}: email`}
                      flip={() => flipEmail(row)}
                      disabled={save.busy}
                    />
                  ) : null}
                </td>
              </tr>
            ))}
        </tbody>
      </table>
      {save.error ? (
        <div role="alert" className="set-error">
          {save.error}
        </div>
      ) : null}
      <div className="set-about">
        Switching a kind off hides it from your bell only. Switch it back on to see those notices again. An email goes
        out after five minutes, unless you read the notice here first. It says what happened, without amounts, cards or
        buyers.
      </div>
      <NotConnected kind="build" what="Alerts on your phone will be set here." />
    </section>
  );
}
