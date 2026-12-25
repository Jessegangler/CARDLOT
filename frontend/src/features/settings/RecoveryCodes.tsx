// The recovery codes, which the server shows only this once (#438).

import { saveFile } from "../../lib/apiClient";

export function RecoveryCodes({ codes, done }: { codes: string[]; done: () => void }) {
  const save = () => {
    const text = `CARDLOT recovery codes. Each works once, in place of a code from your app.\r\n\r\n${codes.join("\r\n")}\r\n`;
    saveFile(new Blob([text], { type: "text/plain" }), "CARDLOT recovery codes.txt");
  };
  return (
    <div className="set-card">
      <div>
        <b>Keep these recovery codes</b>
        <div className="set-about">
          If you lose your phone, one of these gets you in. Each works once. Print them or write them down, and keep
          them away from your phone: CARDLOT can&apos;t show them again.
        </div>
      </div>
      <ul className="set-codes" aria-label="Recovery codes">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="set-row-buttons">
        <button className="btn2" type="button" onClick={save}>
          Save as a file to print
        </button>
        <button className="btn" type="button" onClick={done}>
          I have them
        </button>
      </div>
    </div>
  );
}
