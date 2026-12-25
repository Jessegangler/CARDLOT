// Settings › Account: the second step at sign-in, and what goes with it (#438).

import { useEffect, useState } from "react";
import { ApiError, getJson, postJson } from "../../lib/apiClient";
import { AuthenticatorSetup } from "./AuthenticatorSetup";
import { ProofInputs } from "./ProofInputs";
import { RecoveryCodes } from "./RecoveryCodes";

interface State {
  on: boolean;
  /** It can be moved to another phone, but not switched off. */
  required: boolean;
  codes_left: number;
}

const loadState = () => getJson<State>("/api/auth/second-step");
const reason = (problem: unknown) =>
  problem instanceof ApiError ? problem.message : "Something went wrong. Try again.";

type Doing = "setUp" | "newCodes" | "off";

export function SecondStep({ say }: { say: (text: string) => void }) {
  const [state, setState] = useState<State | null>(null);
  const [doing, setDoing] = useState<Doing | null>(null);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadState().then(setState, (problem) => setError(reason(problem)));
  }, []);

  const open = (what: Doing | null) => {
    setDoing(what);
    setPassword("");
    setCode("");
    setRecoveryCodes(null);
    setError(null);
  };
  const finished = () => {
    open(null);
    loadState().then(setState, (problem) => setError(reason(problem)));
  };

  const confirm = async () => {
    setBusy(true);
    setError(null);
    const proof = { current_password: password, code };
    try {
      if (doing === "off") {
        await postJson("/api/auth/second-step/off", proof);
        say("Signing in takes only your password now.");
        finished();
      } else {
        const answer = await postJson<{ recovery_codes: string[] }>("/api/auth/second-step/recovery-codes", proof);
        setRecoveryCodes(answer.recovery_codes);
      }
    } catch (problem) {
      setError(reason(problem));
    }
    setBusy(false);
  };

  return (
    <>
      <div className="set-row">
        <div>
          <b>Second step at sign-in</b>
          <div className="set-about">
            {state?.on
              ? `On: signing in takes a code from your phone too. You have ${state.codes_left} recovery ${state.codes_left === 1 ? "code" : "codes"} left.`
              : "A code from an app on your phone, so a stolen password alone opens nothing."}
          </div>
        </div>
      </div>
      {doing === "setUp" ? <AuthenticatorSetup hasApp={state?.on} done={finished} /> : null}
      {recoveryCodes ? <RecoveryCodes codes={recoveryCodes} done={finished} /> : null}
      {(doing === "off" || doing === "newCodes") && !recoveryCodes ? (
        <ProofInputs hasApp password={password} code={code} setPassword={setPassword} setCode={setCode} />
      ) : null}
      {error ? (
        <div role="alert" className="set-error">
          {error}
        </div>
      ) : null}
      {state && !recoveryCodes ? (
        <div className="set-row-buttons">
          {doing === null ? (
            <button className="btn2" onClick={() => open("setUp")}>
              {state.on ? "Move to a new phone" : "Set it up"}
            </button>
          ) : null}
          {doing === null && state.on ? (
            <button className="btn2" onClick={() => open("newCodes")}>
              Make new recovery codes
            </button>
          ) : null}
          {doing === null && state.on && !state.required ? (
            <button className="btn2" onClick={() => open("off")}>
              Switch it off
            </button>
          ) : null}
          {doing === "off" || doing === "newCodes" ? (
            <button className="btn2" disabled={busy || !password || !code} onClick={confirm}>
              {doing === "off" ? "Switch it off" : "Make new codes"}
            </button>
          ) : null}
          {doing !== null ? (
            <button className="btn2" onClick={finished}>
              Cancel
            </button>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
