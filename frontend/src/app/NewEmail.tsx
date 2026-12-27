// The page behind the link that is sent to a new email address (#443): from then on they sign in with it.

import { useAction } from "../features/bookkeeping/useLoad";
import { postJson } from "../lib/apiClient";

interface Props {
  token: string;
  done: (email: string) => void;
  cancel: () => void;
}

export function NewEmail({ token, done, cancel }: Props) {
  const saving = useAction();
  const save = () => {
    void saving.run(async () => done((await postJson<{ email: string }>("/api/auth/confirm-email", { token })).email));
  };
  return (
    <>
      <div style={{ fontSize: "14px" }}>From now on you sign in to CARDLOT with the address this link was sent to.</div>
      {saving.error ? (
        <div role="alert" style={{ color: "#d7263d", fontSize: "14px" }}>
          {saving.error}
        </div>
      ) : null}
      <button className="btn" type="button" disabled={saving.busy} onClick={save}>
        {saving.busy ? "Saving…" : "Use this address"}
      </button>
      <button className="btn2" type="button" onClick={cancel}>
        Go to sign in
      </button>
    </>
  );
}
