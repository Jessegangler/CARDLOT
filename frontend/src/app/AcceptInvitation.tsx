// The page behind an invitation's link: pick a username and password (#581).

import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../features/bookkeeping/useLoad";
import { postJson } from "../lib/apiClient";
import { MIN_PASSWORD_LENGTH } from "../lib/passwordRules";
import { CodeInput } from "../features/settings/ProofInputs";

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
  /** They sign in here already, for another business (#443), so they join with the password they have. */
  has_login?: boolean;
  /** Theirs at the business already: they own it, or used it on a PC (#443). */
  username?: string | null;
}

const warning = { color: "#d7263d", fontSize: "14px" };

export function AcceptInvitation({ token, done, cancel }: Props) {
  const invitation = useLoad(() => postJson<InvitationPage>("/api/auth/invitation", { token }));
  const joining = useAction();
  const [typedUsername, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [code, setCode] = useState("");
  const [codeNeeded, setCodeNeeded] = useState(false);
  const username = invitation.data?.username ?? typedUsername;
  const hasLogin = !!invitation.data?.has_login;
  const differs = !hasLogin && again !== "" && password !== again;
  const isPasswordTyped = hasLogin ? password !== "" : password.length >= MIN_PASSWORD_LENGTH && password === again;

  const join = (event: FormEvent) => {
    event.preventDefault();
    void joining.run(async () => {
      const typed = { token, username, password, ...(codeNeeded ? { code } : {}) };
      const made = await postJson<{ username: string; code_needed?: boolean }>("/api/auth/accept-invitation", typed);
      if (made.code_needed) setCodeNeeded(true);
      else done(made.username);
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
        Welcome, {name}. You will work in CARDLOT for {business}.{" "}
        {role ? `Your role: ${role}.` : `Your username there is ${username}.`}{" "}
        {hasLogin
          ? `You have a login here already, for ${email}. It gets you into this business too.`
          : `If you forget your password, the link for a new one goes to ${email}.`}
      </div>
      {invitation.data.username ? null : (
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
      )}
      <label>
        <span className="lbl">
          {hasLogin ? "The password you have" : `Pick a password (${MIN_PASSWORD_LENGTH} characters or more)`}
        </span>
        <input
          className="in"
          type="password"
          autoComplete={hasLogin ? "current-password" : "new-password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {hasLogin ? null : (
        <>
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
        </>
      )}
      {codeNeeded ? (
        <CodeInput label="Code from your authenticator app, or a recovery code" value={code} change={setCode} />
      ) : null}
      {differs || joining.error ? (
        <div role="alert" style={warning}>
          {differs ? "The two passwords don't match." : joining.error}
        </div>
      ) : null}
      <button
        className="btn"
        type="submit"
        disabled={joining.busy || !username.trim() || !isPasswordTyped || (codeNeeded && !code)}
      >
        {joining.busy ? "Saving…" : "Join"}
      </button>
      {back}
    </form>
  );
}
