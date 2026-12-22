// An on/off switch for the Settings pages.

interface ToggleProps {
  on: boolean;
  label: string;
  flip: () => void;
  disabled?: boolean;
}

export function Toggle({ on, label, flip, disabled = false }: ToggleProps) {
  return (
    <button
      className={on ? "set-toggle on" : "set-toggle"}
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={flip}
    >
      <span />
    </button>
  );
}
