// Picking who grades: the graders offered by name, or one the business types in itself (#494).

import { useState } from "react";
import { GRADERS, GRADER_NAME_LENGTH } from "./gradingLogic";

const OTHER = "Another grader…";

interface GraderFieldProps {
  label: string;
  /** The grader picked; "" while another one's name is still to be typed. */
  value: string;
  onChange: (grader: string) => void;
}

export function GraderField({ label, value, onChange }: GraderFieldProps) {
  // A grader saved earlier under the business's own name stays in the list.
  const [start] = useState(value);
  const [typing, setTyping] = useState(false);
  const listed = start && !GRADERS.includes(start) ? [start, ...GRADERS] : GRADERS;
  const pick = (picked: string) => {
    setTyping(picked === OTHER);
    onChange(picked === OTHER ? "" : picked);
  };
  return (
    <>
      <label>
        <span className="lbl">{label}</span>
        <select className="in" value={typing ? OTHER : value} onChange={(e) => pick(e.target.value)}>
          {[...listed, OTHER].map((each) => (
            <option key={each}>{each}</option>
          ))}
        </select>
      </label>
      {typing ? (
        <label>
          <span className="lbl">Grader's name *</span>
          <input
            className="in"
            required
            maxLength={GRADER_NAME_LENGTH}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
      ) : null}
    </>
  );
}
