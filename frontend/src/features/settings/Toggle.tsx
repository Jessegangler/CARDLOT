// An on/off switch for the Settings pages.

export function Toggle({ on, label, flip }: { on: boolean; label: string; flip: () => void }) {
  return (
    <button
      className={on ? "set-toggle on" : "set-toggle"}
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={flip}
    >
      <span />
    </button>
  );
}
