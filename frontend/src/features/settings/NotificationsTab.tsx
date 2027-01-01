// Settings › Notification settings: which notices under the bell each person sees. Saved per person on the server;
// warnings nobody may switch off are locked. Email and phone alerts wait for their connections.

import { ConnectionNote } from "../../lib/ConnectionNote";
import { usesFor } from "../../lib/features";
import { NotConnected } from "../../lib/NotConnected";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { Toggle } from "./Toggle";
import { loadNoticeKinds, saveNoticeKinds, type NoticeKind } from "./usersApi";

export function NotificationsTab({ say }: { say: (text: string) => void }) {
  const kinds = useLoad(loadNoticeKinds);
  const save = useAction();

  if (!kinds.data) {
    return <section className="card set-card">{kinds.error || "Loading your notification settings…"}</section>;
  }
  const flip = (row: NoticeKind) =>
    save.run(async () => {
      await saveNoticeKinds([{ kind: row.kind, shown: !row.shown }]);
      say(row.shown ? `"${row.label}" is off for you.` : `"${row.label}" is on again.`);
    }, kinds.reload);

  return (
    <section className="card set-card">
      <ConnectionNote to="ebay" what="Once you are, the bell rings for eBay too, such as when a card sells." />
      <table className="set-table">
        <thead>
          <tr>
            <th>Tell me about</th>
            <th>In the app</th>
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
        Switching a kind off hides it from your bell only. Switch it back on to see those notices again.
      </div>
      <NotConnected
        kind="build"
        what="Email and phone alerts, quiet hours and a daily summary will be set here."
        needs="an email service and phone push"
      />
    </section>
  );
}
