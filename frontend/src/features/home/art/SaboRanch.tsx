// Sabo, CARDLOT's AI helper, drawn full length in a cute chibi style: a blonde cowgirl with big sparkly blue eyes,
// the brown hat with the dark band and gold concho, denim shirt and red bandana (the same look as the small avatar
// in assets/sabo-avatar.svg), standing at sunset beside her round little palomino pony. Our own character. Ids
// are prefixed so the picture can appear more than once.

import { RanchSky, Tumbleweed } from "./RanchScenery";

export function SaboRanch({ id, width = 520 }: { id: string; width?: number }) {
  const p = (name: string) => `${id}-${name}`;
  const url = (name: string) => `url(#${p(name)})`;
  /** A big anime eye: white, blue iris, dark pupil, two highlights, lashes on the outer side. flip mirrors it. */
  const eye = (cx: number, cy: number, flip: boolean) => (
    <g transform={`translate(${cx} ${cy}) scale(${flip ? -1.15 : 1.15} 1.15)`}>
      <ellipse cx="0" cy="0" rx="9" ry="11.5" fill="#fff" />
      <ellipse cx="0" cy="1.5" rx="7.4" ry="9.8" fill={url("iris")} />
      <ellipse cx="0" cy="2.5" rx="4" ry="5.4" fill="#0b1a33" />
      <ellipse cx="-2.8" cy="-3" rx="2.8" ry="3.4" fill="#fff" />
      <circle cx="3" cy="5.5" r="1.5" fill="#fff" opacity=".9" />
      <path d="M-10 -7 Q0 -14 10 -7" stroke="#3b2412" strokeWidth="2.6" fill="none" strokeLinecap="round" />
      <path d="M-9 -8 L-13 -11 M-10 -5 L-14 -6" stroke="#3b2412" strokeWidth="1.6" strokeLinecap="round" />
    </g>
  );
  const sparkle = (x: number, y: number) =>
    `M${x} ${y - 5} L${x + 1.5} ${y - 1.5} L${x + 5} ${y} L${x + 1.5} ${y + 1.5} L${x} ${y + 5} ` +
    `L${x - 1.5} ${y + 1.5} L${x - 5} ${y} L${x - 1.5} ${y - 1.5} Z`;
  return (
    <svg width={width} height={(width * 300) / 520} viewBox="0 0 520 300" role="img" aria-label="Sabo and her pony">
      <defs>
        <linearGradient id={p("sky")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3a4fb0" />
          <stop offset="55%" stopColor="#f07a9a" />
          <stop offset="100%" stopColor="#ffc777" />
        </linearGradient>
        <linearGradient id={p("ground")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e7b56e" />
          <stop offset="100%" stopColor="#b9773a" />
        </linearGradient>
        <linearGradient id={p("hair")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff0a8" />
          <stop offset="100%" stopColor="#f0b93f" />
        </linearGradient>
        <linearGradient id={p("coat")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffd99a" />
          <stop offset="100%" stopColor="#e9a85a" />
        </linearGradient>
        <linearGradient id={p("mane")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fffaf0" />
          <stop offset="100%" stopColor="#f3e2b8" />
        </linearGradient>
        <linearGradient id={p("denim")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#5b8fe0" />
          <stop offset="100%" stopColor="#3566b8" />
        </linearGradient>
        <linearGradient id={p("iris")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1f5fc8" />
          <stop offset="100%" stopColor="#5ec3ff" />
        </linearGradient>
        <linearGradient id={p("pony-iris")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#5a3214" />
          <stop offset="100%" stopColor="#b8742e" />
        </linearGradient>
        <radialGradient id={p("sun")} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff6d0" />
          <stop offset="60%" stopColor="#ffd77a" />
          <stop offset="100%" stopColor="#ffd77a" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Sunset sky, sparkles, hills, fence, ground, flowers */}
      <rect width="520" height="300" rx="18" fill={url("sky")} />
      <circle cx="430" cy="150" r="78" fill={url("sun")} />
      <circle cx="430" cy="150" r="36" fill="#fff3c8" />
      {[
        [50, 40],
        [120, 22],
        [220, 48],
        [330, 26],
        [480, 50],
        [400, 72],
      ].map(([x, y]) => (
        <path key={`${x}`} d={sparkle(x, y)} fill="#fff" opacity=".85" />
      ))}
      <RanchSky />
      <path
        d="M0 196 Q100 160 200 186 Q300 158 400 188 Q460 172 520 184 L520 300 L0 300 Z"
        fill="#b8577a"
        opacity=".6"
      />
      <path d="M0 214 Q130 192 260 210 Q390 192 520 208 L520 300 L0 300 Z" fill="#8f4a6e" opacity=".55" />
      <path d="M0 238 Q260 220 520 238 L520 300 L0 300 Z" fill={url("ground")} />
      <g stroke="#8a5527" strokeWidth="4" strokeLinecap="round">
        {[16, 60, 480, 508].map((x) => (
          <line key={x} x1={x} y1="214" x2={x} y2="242" />
        ))}
        <line x1="8" y1="222" x2="70" y2="220" />
        <line x1="8" y1="232" x2="70" y2="230" />
        <line x1="470" y1="222" x2="515" y2="220" />
        <line x1="470" y1="232" x2="515" y2="230" />
      </g>
      <Tumbleweed />
      {[
        [70, 266],
        [214, 276],
        [480, 270],
      ].map(([x, y]) => (
        <g key={`${x}`} transform={`translate(${x} ${y})`}>
          {[0, 72, 144, 216, 288].map((turn) => (
            <circle key={turn} cx="0" cy="-4" r="3" fill="#fff" transform={`rotate(${turn})`} />
          ))}
          <circle r="2.4" fill="#f2b705" />
        </g>
      ))}
      <ellipse cx="350" cy="262" rx="110" ry="9" fill="#7a4a22" opacity=".3" />
      <ellipse cx="140" cy="262" rx="44" ry="7" fill="#7a4a22" opacity=".3" />

      {/* The pony: round body, short legs, big head, fluffy mane and tail */}
      <g>
        <path
          d="M420 176 Q460 168 462 206 Q462 236 446 250 Q448 220 436 204 Q430 194 418 190 Z"
          fill={url("mane")}
          stroke="#e6cf9a"
          strokeWidth="1.5"
        />
        {[298, 322, 372, 396].map((x, i) => (
          <g key={x}>
            <rect x={x} y="214" width="20" height="42" rx="9" fill={i % 2 ? "#eaa75a" : url("coat")} />
            <rect x={x - 1} y="248" width="22" height="11" rx="5" fill="#7a4a22" />
          </g>
        ))}
        <ellipse cx="350" cy="196" rx="80" ry="44" fill={url("coat")} />
        <ellipse cx="342" cy="182" rx="50" ry="16" fill="#fff" opacity=".18" />
        {/* saddle blanket with a star, and a little saddle */}
        <path d="M322 158 Q352 150 382 158 L388 204 Q352 214 316 204 Z" fill="#d7263d" />
        <path d="M322 158 Q352 150 382 158 L384 166 Q352 158 320 166 Z" fill="#fff" opacity=".35" />
        <path
          d="M352 176 L355.5 184 L364 184.5 L357.5 190 L359.5 198 L352 193.5 L344.5 198 L346.5 190 L340 184.5 L348.5 184 Z"
          fill="#ffd84a"
        />
        <path d="M330 152 Q352 140 374 152 L372 162 Q352 154 332 162 Z" fill="#8a5527" />
        <path d="M346 146 Q352 134 360 146" stroke="#6b3a1c" strokeWidth="5" fill="none" strokeLinecap="round" />
        {/* neck and big head */}
        <path d="M302 186 Q292 160 286 140 L318 132 Q322 160 330 180 Z" fill={url("coat")} />
        <ellipse cx="278" cy="128" rx="44" ry="40" fill={url("coat")} />
        <ellipse cx="248" cy="148" rx="26" ry="20" fill="#ffe6bd" />
        <ellipse cx="238" cy="146" rx="2.6" ry="3.4" fill="#a0622a" />
        <ellipse cx="252" cy="144" rx="2.6" ry="3.4" fill="#a0622a" />
        <path d="M240 158 Q248 164 256 158" stroke="#a0622a" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <ellipse cx="294" cy="146" rx="7" ry="4" fill="#ff9fb4" opacity=".6" />
        <g transform="translate(284 122)">
          <ellipse rx="10" ry="12.5" fill="#fff" />
          <ellipse cy="1.5" rx="8" ry="10.5" fill={url("pony-iris")} />
          <ellipse cy="2.5" rx="4.4" ry="6" fill="#1a0e05" />
          <ellipse cx="-3" cy="-3.5" rx="3" ry="3.6" fill="#fff" />
          <circle cx="3.2" cy="6" r="1.6" fill="#fff" />
          <path d="M-11 -8 Q0 -16 11 -8 M10 -9 L14 -13 M11 -6 L15 -8" stroke="#5a3214" strokeWidth="2" fill="none" />
        </g>
        {/* ears */}
        <path d="M286 92 L294 64 L306 96 Z" fill={url("coat")} />
        <path d="M290 90 L295 72 L301 92 Z" fill="#ffb8c4" />
        <path d="M262 92 L262 66 L276 90 Z" fill="#eaa75a" />
        {/* fluffy mane with a red bow */}
        {[
          [302, 92, 13],
          [314, 106, 14],
          [322, 124, 14],
          [326, 144, 13],
          [328, 162, 11],
          [270, 88, 11],
          [284, 84, 12],
        ].map(([cx, cy, r]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill={url("mane")} stroke="#e6cf9a" strokeWidth="1.2" />
        ))}
        <path d="M262 92 Q256 104 262 112 Q270 100 278 108 Q280 96 272 90 Z" fill={url("mane")} />
        <g transform="translate(300 84) rotate(-15)">
          <path d="M0 0 L-12 -8 L-12 8 Z M0 0 L12 -8 L12 8 Z" fill="#d7263d" />
          <circle r="3.5" fill="#b51d31" />
        </g>
        {/* bridle: a noseband round the muzzle and a cheek strap up behind the ear, meeting at a brass ring */}
        <path d="M226 134 Q248 124 270 140 Q256 168 230 164" stroke="#d7263d" strokeWidth="3.5" fill="none" />
        <path d="M270 140 Q260 118 266 92" stroke="#d7263d" strokeWidth="3.5" fill="none" />
        <circle cx="270" cy="140" r="4" fill="#ffd84a" stroke="#c99630" strokeWidth="1.2" />
      </g>

      {/* Sabo */}
      <g>
        {/* reins: from her hand, sagging a little, up to the bridle ring at the pony's cheek */}
        <path d="M186 196 Q236 214 268 143" stroke="#b51d31" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        {/* long hair behind */}
        <path d="M92 120 Q80 190 104 222 Q140 232 176 222 Q200 190 188 120 Z" fill={url("hair")} />
        {/* legs and boots */}
        <rect x="122" y="214" width="15" height="30" rx="6" fill="#2c4a8a" />
        <rect x="144" y="214" width="15" height="30" rx="6" fill="#33569e" />
        <path d="M116 240 L138 240 L140 258 Q124 262 112 258 Q110 248 116 240 Z" fill="#8a5527" />
        <path d="M142 240 L164 240 L170 258 Q156 262 142 258 Z" fill="#8a5527" />
        <path d="M118 246 Q127 250 136 246 M146 246 Q155 250 164 246" stroke="#ffd84a" strokeWidth="1.4" fill="none" />
        {/* body: denim shirt with buttons, belt with a gold buckle, red bandana */}
        <path d="M112 166 Q140 154 168 166 L172 218 L108 218 Z" fill={url("denim")} />
        <path d="M140 176 V214" stroke="#2f5aa8" strokeWidth="1.2" />
        {[184, 196].map((y) => (
          <circle key={y} cx="140" cy={y} r="1.8" fill="#eaf1fb" />
        ))}
        <rect x="108" y="208" width="64" height="9" rx="2" fill="#6b3a1c" />
        <rect x="133" y="206" width="14" height="13" rx="3" fill="#ffd84a" stroke="#c99630" />
        <path d="M122 162 Q140 158 158 162 L140 184 Z" fill="#d7263d" />
        <circle cx="134" cy="168" r="1.3" fill="#fff" opacity=".8" />
        <circle cx="146" cy="170" r="1.3" fill="#fff" opacity=".8" />
        {/* arms: a wave, and the reins */}
        <path d="M114 170 Q84 160 70 138 L80 130 Q96 150 120 162 Z" fill={url("denim")} />
        <circle cx="72" cy="128" r="8" fill="#ffe4cf" />
        <path
          d="M62 120 L65 113 M70 117 L71 109 M78 118 L81 111"
          stroke="#ffe4cf"
          strokeWidth="3.4"
          strokeLinecap="round"
        />
        <path
          d="M54 116 Q50 124 54 132 M48 112 Q42 124 48 136"
          stroke="#fff"
          strokeWidth="2"
          fill="none"
          opacity=".8"
        />
        <path d="M166 170 Q182 182 184 196 L176 200 Q172 186 160 178 Z" fill={url("denim")} />
        <circle cx="184" cy="198" r="7" fill="#ffe4cf" />
        {/* big round head and bangs */}
        <circle cx="140" cy="118" r="46" fill="#ffe4cf" />
        <path
          d="M94 116 Q96 80 140 76 Q184 80 186 116 Q174 98 162 100 Q156 92 150 102 Q140 88 128 102 Q120 94 114 104 Q104 100 94 116 Z"
          fill={url("hair")}
        />
        <path d="M94 112 Q86 150 96 176 L106 170 Q98 146 102 118 Z" fill={url("hair")} />
        <path d="M186 112 Q194 150 184 176 L174 170 Q182 146 178 118 Z" fill={url("hair")} />
        <path d="M118 92 Q126 86 134 90" stroke="#fff6cf" strokeWidth="3" fill="none" strokeLinecap="round" />
        {/* face */}
        {eye(122, 124, false)}
        {eye(158, 124, true)}
        <ellipse cx="108" cy="140" rx="8" ry="4.5" fill="#ff9fb4" opacity=".6" />
        <ellipse cx="172" cy="140" rx="8" ry="4.5" fill="#ff9fb4" opacity=".6" />
        <path d="M132 144 Q140 152 148 144 Q140 148 132 144 Z" fill="#e0566e" stroke="#b5485c" strokeWidth="1.5" />
        {/* cowboy hat, as in the avatar: upturned brim, pinched crown, dark band, gold concho */}
        <g transform="translate(140 80)">
          <path
            d="M-64 6 Q-56 -8 -36 -2 Q0 10 36 -2 Q56 -8 64 6 Q44 18 0 18 Q-44 18 -64 6 Z"
            fill="#7a4a22"
            stroke="#4a2a10"
            strokeWidth="1.5"
          />
          <path
            d="M-32 2 Q-36 -36 -18 -40 Q-9 -32 0 -36 Q9 -32 18 -40 Q36 -36 32 2 Q0 12 -32 2 Z"
            fill="#9a6232"
            stroke="#4a2a10"
            strokeWidth="1.5"
          />
          <path d="M0 -36 Q-2 -18 0 4" stroke="#7a4a22" strokeWidth="2" fill="none" />
          <path d="M-32 -6 Q0 4 32 -6 L32 2 Q0 12 -32 2 Z" fill="#3b2412" />
          <circle cx="0" cy="4" r="3.6" fill="#ffd84a" stroke="#c99630" />
          <path d="M-22 -30 Q-16 -36 -10 -32" stroke="#c8864a" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  );
}
