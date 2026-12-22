// The moving scenery behind Sabo (art/SaboRanch.tsx): clouds that drift, and a little bird and a tumbleweed that pass
// now and then. home.css moves them. For people who asked for less motion the clouds stand still and the two visitors
// stay away. Sabo and her pony never move.

import type { CSSProperties } from "react";

/** Each cloud: its height, its size, where it is on its way across (in seconds), and where it rests when still. */
const CLOUDS = [
  { y: 58, size: 1, start: -20, rest: 20 },
  { y: 34, size: 0.7, start: -62, rest: 250 },
  { y: 84, size: 0.8, start: -100, rest: 400 },
];

/** Drawn between the sky and the hills. */
export function RanchSky() {
  return (
    <>
      {CLOUDS.map(({ y, size, start, rest }) => (
        <g
          key={y}
          className="ranch-cloud"
          style={{ "--rest": `${rest}px`, animationDelay: `${start}s` } as CSSProperties}
        >
          <g transform={`translate(0 ${y}) scale(${size})`}>
            <path d="M8 24 Q-4 8 16 8 Q24 -10 44 0 Q62 -10 70 8 Q92 8 82 24 Z" fill="#ffe3ea" opacity=".6" />
            <path d="M16 8 Q24 -10 44 0 Q30 0 26 12 Z" fill="#fff" opacity=".5" />
          </g>
        </g>
      ))}
      <g className="ranch-bird">
        <g transform="translate(0 66)">
          <path d="M-11 1 L-20 -4 L-18 5 Z" fill="#3566b8" />
          <ellipse rx="12" ry="8.5" fill="#5b8fe0" />
          <ellipse cx="2" cy="4" rx="7.4" ry="4" fill="#ffe9c4" />
          <circle cx="9" cy="-5" r="7.4" fill="#5b8fe0" />
          <path d="M15.6 -6 L22 -3.6 L15.4 -1.6 Z" fill="#f0b93f" />
          <circle cx="11" cy="-6" r="2.6" fill="#0b1a33" />
          <circle cx="10.2" cy="-7" r="1" fill="#fff" />
          <circle cx="8.4" cy="-1.8" r="1.7" fill="#ff9fb0" opacity=".8" />
          <path className="ranch-wing" d="M4 -2 Q-4 -22 -13 -16 Q-12 -4 -4 0 Z" fill="#3566b8" />
        </g>
      </g>
    </>
  );
}

/** Drawn on the ground, behind Sabo and her pony. */
export function Tumbleweed() {
  return (
    <g className="ranch-tumbleweed">
      <g transform="translate(0 236)">
        <ellipse cy="15" rx="13" ry="3" fill="#6b3d17" opacity=".3" />
        <g className="ranch-hop">
          <g className="ranch-roll" fill="none" stroke="#8a5527" strokeWidth="2" strokeLinecap="round">
            <circle r="13" fill="#d9a45c" />
            <path d="M-12 -3 Q0 -14 11 -5 M-11 6 Q2 -6 12 3 M-6 11 Q-8 -4 4 -12 M3 12 Q12 0 1 -7 M-9 -8 Q-2 6 9 8" />
          </g>
        </g>
      </g>
    </g>
  );
}
