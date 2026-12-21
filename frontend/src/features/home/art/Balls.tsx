// Drawn sports balls (SVG) for the home page: shaded, with real seams and stitching, so they look like objects and
// not emoji. Each takes a size in pixels. Ids are prefixed so several can sit on one page.

interface BallProps {
  size?: number;
  id: string;
}

/** Baseball: white leather, two red-stitched seams. */
export function Baseball({ size = 64, id }: BallProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-leather`} cx="38%" cy="32%" r="70%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="70%" stopColor="#ece8e1" />
          <stop offset="100%" stopColor="#c9c2b6" />
        </radialGradient>
      </defs>
      <ellipse cx="52" cy="94" rx="30" ry="4" fill="rgba(10,31,68,.18)" />
      <circle cx="50" cy="48" r="44" fill={`url(#${id}-leather)`} />
      <path d="M22 14 C40 30 40 66 22 82" fill="none" stroke="#c8102e" strokeWidth="1.6" />
      <path d="M78 14 C60 30 60 66 78 82" fill="none" stroke="#c8102e" strokeWidth="1.6" />
      <path
        d="M22 14 C40 30 40 66 22 82"
        fill="none"
        stroke="#c8102e"
        strokeWidth="5"
        strokeDasharray="1.4 4.2"
        transform="translate(2.5 0)"
        opacity=".85"
      />
      <path
        d="M78 14 C60 30 60 66 78 82"
        fill="none"
        stroke="#c8102e"
        strokeWidth="5"
        strokeDasharray="1.4 4.2"
        transform="translate(-2.5 0)"
        opacity=".85"
      />
      <ellipse cx="36" cy="26" rx="12" ry="7" fill="#fff" opacity=".55" />
    </svg>
  );
}

/** Basketball: pebbled orange, black channels. */
export function Basketball({ size = 64, id }: BallProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-skin`} cx="38%" cy="32%" r="72%">
          <stop offset="0%" stopColor="#ffa25a" />
          <stop offset="60%" stopColor="#e2641c" />
          <stop offset="100%" stopColor="#a63f0c" />
        </radialGradient>
        <clipPath id={`${id}-clip`}>
          <circle cx="50" cy="48" r="44" />
        </clipPath>
      </defs>
      <ellipse cx="52" cy="94" rx="30" ry="4" fill="rgba(10,31,68,.18)" />
      <circle cx="50" cy="48" r="44" fill={`url(#${id}-skin)`} />
      <g clipPath={`url(#${id}-clip)`} fill="none" stroke="#1b1208" strokeWidth="2.6">
        <line x1="50" y1="2" x2="50" y2="94" />
        <line x1="4" y1="48" x2="96" y2="48" />
        <path d="M18 12 C34 30 34 66 18 84" />
        <path d="M82 12 C66 30 66 66 82 84" />
      </g>
      <circle cx="50" cy="48" r="44" fill="none" stroke="#7a2e08" strokeWidth="1.5" />
      <ellipse cx="36" cy="26" rx="12" ry="7" fill="#fff" opacity=".28" />
    </svg>
  );
}

/** Football: brown leather, white stripes and laces. */
export function Football({ size = 64, id }: BallProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-hide`} cx="40%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#a8622f" />
          <stop offset="65%" stopColor="#7b3f18" />
          <stop offset="100%" stopColor="#4e250c" />
        </radialGradient>
        <clipPath id={`${id}-clip`}>
          <ellipse cx="50" cy="48" rx="46" ry="27" transform="rotate(-32 50 48)" />
        </clipPath>
      </defs>
      <ellipse cx="52" cy="94" rx="30" ry="4" fill="rgba(10,31,68,.18)" />
      <ellipse cx="50" cy="48" rx="46" ry="27" transform="rotate(-32 50 48)" fill={`url(#${id}-hide)`} />
      <g clipPath={`url(#${id}-clip)`} transform="rotate(-32 50 48)" stroke="#f4efe6" fill="none">
        <line x1="16" y1="20" x2="16" y2="76" strokeWidth="4" />
        <line x1="84" y1="20" x2="84" y2="76" strokeWidth="4" />
        <line x1="34" y1="48" x2="66" y2="48" strokeWidth="2.4" />
        {[38, 44, 50, 56, 62].map((x) => (
          <line key={x} x1={x} y1="43" x2={x} y2="53" strokeWidth="2.4" strokeLinecap="round" />
        ))}
      </g>
      <ellipse cx="38" cy="34" rx="13" ry="5" transform="rotate(-32 38 34)" fill="#fff" opacity=".22" />
    </svg>
  );
}
