import { useId, useState } from "react";

/** Something to paste on another site, with a button that copies it. Without the clipboard it can still be selected. */
export function CopyRow({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const id = useId();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false); // no permission, or no https: the text is selected, so Ctrl+C copies it
      document.querySelector<HTMLInputElement>(`#${CSS.escape(id)}`)?.select();
    }
  };
  return (
    <>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      <div className="guide-box-row">
        <input id={id} className="in" readOnly value={text} onFocus={(event) => event.target.select()} />
        <button className="btn2" type="button" onClick={() => void copy()}>
          {copied ? "✓ Copied" : "Copy"}
        </button>
      </div>
    </>
  );
}
