// The page behind an invitation's link: pick a username and password (#581).

import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../features/bookkeeping/useLoad";
import { postJson } from "../lib/apiClient";
import { MIN_PASSWORD_LENGTH } from "../lib/passwordRules";

interface Props {
  token: string;
  done: (username: string) => void;
  cancel: () => void;
}

interface InvitationPage {
  name: string;
  email: string;
  business: string;
  role: string;
}

const warning = { color: "#d7263d", fontSize: "14px" };

export function AcceptInvitation({ token, done, cancel }: Props) {
  const invitation = useLoad(() => postJson<InvitationPage>("/api/auth/invitation", { token }));
  const joining = useAction();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const differs = again !== "" && password !== again;

  const join = (event: FormEvent) => {
    event.preventDefault();
    void joining.run(async () => {
      const made = await postJson<{ username: string }>("/api/auth/accept-invitation", { token, username, password });
      done(made.username);
    });
  };

  const back = (
    <button className="btn2" type="button" onClick={cancel}>
      Go to sign in
    </button>
  );
  if (!invitation.data) {
    return (
      <>
        {invitation.error ? (
          <div role="alert" style={warning}>
            {invitation.error}
          </div>
        ) : (
          <div style={{ fontSize: "14px" }}>Opening your invitation…</div>
        )}
        {back}
      </>
    );
  }
  const { name, email, business, role } = invitation.data;
  return (
    <form onSubmit={join} style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{ fontSize: "14px" }}>
        Welcome, {name}. You will work in CARDLOT for {business}. Your role: {role}. If you forget your password, the
        link for a new one goes to {email}.
      </div>
      <label>
        <span className="lbl">Pick a username</span>
        <input
          className="in"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
        />
      </label>
      <label>
        <span className="lbl">Pick a password ({MIN_PASSWORD_LENGTH} characters or more)</span>
        <input
          className="in"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <label>
        <span className="lbl">The same password again</span>
        <input
          className="in"
          type="password"
          autoComplete="new-password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
        />
      </label>
      <div style={{ fontSize: "12.5px", color: "var(--muted)" }}>A few words in a row is easy to remember.</div>
      {differs || joining.error ? (
        <div role="alert" style={warning}>
          {differs ? "The two passwords don't match." : joining.error}
        </div>
      ) : null}
      <button
        className="btn"
        type="submit"
        disabled={joining.busy || !username.trim() || password.length < MIN_PASSWORD_LENGTH || password !== again}
      >
        {joining.busy ? "Saving…" : "Join"}
      </button>
      {back}
    </form>
  );
}
