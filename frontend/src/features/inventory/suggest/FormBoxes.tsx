// The boxes in the forms that suggest what is already in inventory: card titles and players. Anything
// can still be typed; picking a suggestion only saves typing it, and keeps the spelling the same.

import type { CSSProperties } from "react";
import { SuggestBox } from "./SuggestBox";
import { suggestPlayers, suggestTitles } from "./suggestions";

interface FormBoxProps {
  value: string;
  onChange: (text: string) => void;
  label?: string;
  ariaLabel?: string;
  placeholder?: string;
  maxLength?: number;
  className?: string;
  inputStyle?: CSSProperties;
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
