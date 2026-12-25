// Setting up the second step at sign-in (#438): the password, the QR code to scan, the first code from the app, and
// then the recovery codes. Settings › Account shows it, and so does the sign-in page for who can't do without it.

import { useState, type FormEvent } from "react";
import { ApiError, postJson } from "../../lib/apiClient";
import "./settings.css";
import { CodeInput, ProofInputs } from "./ProofInputs";
import { RecoveryCodes } from "./RecoveryCodes";

interface NewApp {
  key: string;
  picture: string;
}

interface Props {
  /** They have an app already, and this is a new phone: a code from the old one is needed too. */
  hasApp?: boolean;
  /** Typed a moment ago at sign-in, so it isn't asked twice. */
  typedPassword?: string;
  /** After the recovery codes were shown. */
  done: () => void;
}

export function AuthenticatorSetup({ hasApp = false, typedPassword = "", done }: Props) {
  const [password, setPassword] = useState(typedPassword);
  const [oldCode, setOldCode] = useState("");
  const [app, setApp] = useState<NewApp | null>(null);
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const next = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (app) {
        const answer = await postJson<{ recovery_codes: string[] }>("/api/auth/second-step/confirm", { code });
        setRecoveryCodes(answer.recovery_codes);
      } else {
        const proof = { current_password: password, code: oldCode };
        setApp(await postJson<NewApp>("/api/auth/second-step/start", proof));
      }
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    }
    setBusy(false);
  };

  if (recoveryCodes) return <RecoveryCodes codes={recoveryCodes} done={done} />;
  return (
    <form className="set-card" onSubmit={next}>
      {app ? (
        <>
          <div>Scan this with the authenticator app on your phone, then type the six numbers it shows.</div>
          <img className="set-qr" src={app.picture} alt="QR code for your authenticator app" />
          <div className="set-about">
            Can&apos;t scan it? Type this key in the app: <code className="set-key">{app.key}</code>
          </div>
          <CodeInput label="The six numbers from the app" value={code} change={setCode} />
        </>
      ) : (
        <>
          <div>
            You need an authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or the
            password app that came with it.
          </div>
          <ProofInputs
            hasApp={hasApp}
            password={password}
            code={oldCode}
            setPassword={setPassword}
            setCode={setOldCode}
          />
        </>
      )}
      {error ? (
        <div role="alert" className="set-error">
          {error}
        </div>
      ) : null}
      <div>
        <button className="btn" type="submit" disabled={busy || !(app ? code : password)}>
          {app ? "Switch it on" : "Next"}
        </button>
      </div>
    </form>
  );
}
