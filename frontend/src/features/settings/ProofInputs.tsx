// "Type your password again", with a code for who has an authenticator app (#438).

interface CodeProps {
  label: string;
  value: string;
  change: (value: string) => void;
}

/** A code from the app, or a recovery code. The phone can fill it in by itself. */
export function CodeInput({ label, value, change }: CodeProps) {
  return (
    <label>
      <span className="lbl">{label}</span>
      <input
        className="in"
        autoComplete="one-time-code"
        autoCapitalize="none"
        spellCheck={false}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}

interface Props {
  hasApp: boolean;
  password: string;
  code: string;
  setPassword: (value: string) => void;
  setCode: (value: string) => void;
}

export function ProofInputs({ hasApp, password, code, setPassword, setCode }: Props) {
  return (
    <div className="set-fields">
      <label>
        <span className="lbl">Your password, to be sure it&apos;s you</span>
        <input
          className="in"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {hasApp ? <CodeInput label="Code from your app, or a recovery code" value={code} change={setCode} /> : null}
    </div>
  );
}
