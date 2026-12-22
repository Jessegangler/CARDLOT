// Points and limb outlines for the figures in the sports scenes (art/figure.tsx).

export type Point = [x: number, y: number];

export const INK = "#101426";

export function between([ax, ay]: Point, [bx, by]: Point, t: number): Point {
  return [ax + (bx - ax) * t, ay + (by - ay) * t];
}

/** The angle from one point to another, in degrees. */
export function angleOf([ax, ay]: Point, [bx, by]: Point): number {
  return (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
}

/** A round spot, as a path, so it can sit in the same shape as limbs. */
export function spot([x, y]: Point, r: number): string {
  return `M${x - r} ${y} a${r} ${r} 0 1 1 ${2 * r} 0 a${r} ${r} 0 1 1 ${-2 * r} 0 Z`;
}

/** A limb from a to b with round ends: `start` and `end` are half its width there, `middle` is the muscle. */
export function limb(a: Point, b: Point, start: number, middle: number, end: number): string {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const at = (t: number, out: number) => {
    const [x, y] = between(a, b, t);
    return `${(x - uy * out).toFixed(1)} ${(y + ux * out).toFixed(1)}`;
  };
  return [
    `M${at(0, start)}`,
    `Q${at(0.4, middle * 1.25)} ${at(1, end)}`,
    `A${end} ${end} 0 0 0 ${at(1, -end)}`,
    `Q${at(0.4, -middle * 1.25)} ${at(0, -start)}`,
    `A${start} ${start} 0 0 0 ${at(0, start)} Z`,
  ].join(" ");
}
