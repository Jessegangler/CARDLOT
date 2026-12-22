// The boxes in the forms that suggest what was used before: vendors and buyers, card titles, and players. Anything
// can still be typed; picking a suggestion only saves typing it, and keeps the spelling the same.

import type { CSSProperties } from "react";
import { SuggestBox } from "./SuggestBox";
import { suggestNames, suggestPlayers, suggestTitles, type NameKind } from "./suggestions";

interface FormBoxProps {
  value: string;
  onChange: (text: string) => void;
  /** Enter without a highlighted suggestion. */
  onEnter?: () => void;
  label?: string;
  ariaLabel?: string;
  placeholder?: string;
  maxLength?: number;
  className?: string;
  inputStyle?: CSSProperties;
}

export function NameBox({ kind, onChange, ...box }: FormBoxProps & { kind: NameKind }) {
  return (
    <SuggestBox
      {...box}
      onType={onChange}
      onPick={({ title }) => onChange(title)}
      load={(text) => suggestNames(kind, text)}
      loadKey={kind}
      listLabel={kind === "vendor" ? "Vendors used before" : "Buyers used before"}
    />
  );
}

export function TitleBox({ onChange, ...box }: FormBoxProps) {
  return (
    <SuggestBox
      {...box}
      onType={onChange}
      onPick={({ title }) => onChange(title)}
      load={suggestTitles}
      listLabel="Titles already in inventory"
    />
  );
}

export function PlayerBox({ onChange, ...box }: FormBoxProps) {
  return (
    <SuggestBox
      {...box}
      onType={onChange}
      onPick={({ title }) => onChange(title)}
      load={suggestPlayers}
      listLabel="Players already in inventory"
    />
  );
}
