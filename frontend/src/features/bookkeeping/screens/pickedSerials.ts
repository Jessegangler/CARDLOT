/** Reads the serials typed for a payout line: "CL-000412", or for a lot "CL-000412, CL-000413 x3". */

export interface PickedSerial {
  serial: string;
  /** How many out of a group, when it was typed. */
  count?: number;
}

export function pickedSerials(typed: string): PickedSerial[] {
  // "CL-000412 x 3" and "CL-000412 ×3" say the same.
  const joined = typed.replace(/\s*[x×]\s*(\d+)(?=$|[\s,;])/gi, "×$1");
  return joined
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((word) => {
      const [serial = "", count] = word.split("×");
      return count ? { serial, count: Number(count) } : { serial };
    });
}
