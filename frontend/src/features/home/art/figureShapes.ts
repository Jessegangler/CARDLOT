// Points and limb outlines for the figures in the sports scenes (art/figure.tsx).

export type Point = [x: number, y: number];

export const INK = "#0b1220";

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

/** An angular limb from a to b: `start` and `end` are half its width there, `middle` is the muscle. */
export function limb(a: Point, b: Point, start: number, middle: number, end: number): string {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const at = (along: number, out: number) =>
    `${(a[0] + ux * along - uy * out).toFixed(1)} ${(a[1] + uy * along + ux * out).toFixed(1)}`;
  return `M${[
    at(-start * 0.7, start * 0.45),
    at(length * 0.32, middle * 1.12),
    at(length, end),
    at(length + end * 0.7, end * 0.3),
    at(length + end * 0.5, -end * 0.7),
    at(length * 0.4, -middle * 0.92),
    at(0, -start),
    at(-start * 0.8, -start * 0.4),
  ].join(" L")} Z`;
}
