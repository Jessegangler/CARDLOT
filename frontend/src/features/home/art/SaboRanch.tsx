// Sabo, CARDLOT's AI helper, drawn full length: a blonde cowgirl in a hat, denim shirt and red bandana (the same
// look as the small avatar in assets/sabo-avatar.svg), standing at sunset beside her palomino horse. Our own
// character. Ids are prefixed so the picture can appear more than once.

export function SaboRanch({ id, width = 520 }: { id: string; width?: number }) {
  const p = (name: string) => `${id}-${name}`;
  const url = (name: string) => `url(#${p(name)})`;
  return (
    <svg width={width} height={(width * 300) / 520} viewBox="0 0 520 300" role="img" aria-label="Sabo and her horse">
      <defs>
        <linearGradient id={p("sky")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1b2d6b" />
          <stop offset="55%" stopColor="#d9566b" />
          <stop offset="100%" stopColor="#ffb35c" />
        </linearGradient>
        <linearGradient id={p("ground")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c98a4b" />
          <stop offset="100%" stopColor="#8a5527" />
        </linearGradient>
        <linearGradient id={p("hair")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffe38a" />
          <stop offset="100%" stopColor="#e2a93a" />
        </linearGradient>
        <linearGradient id={p("coat")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f0c27a" />
          <stop offset="100%" stopColor="#c98a3e" />
        </linearGradient>
        <linearGradient id={p("mane")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff6dc" />
          <stop offset="100%" stopColor="#e9d6a6" />
        </linearGradient>
        <linearGradient id={p("denim")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#2f5fa8" />
          <stop offset="100%" stopColor="#4a7fd0" />
        </linearGradient>
        <radialGradient id={p("sun")} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff3c4" />
          <stop offset="60%" stopColor="#ffd26b" />
          <stop offset="100%" stopColor="#ffd26b" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Sunset, hills and fence */}
      <rect width="520" height="300" rx="18" fill={url("sky")} />
      <circle cx="380" cy="150" r="70" fill={url("sun")} />
      <circle cx="380" cy="150" r="34" fill="#fff0bf" />
      {[[60, 40], [140, 26], [470, 56], [300, 30], [210, 60]].map(([x, y]) => (
        <circle key={`${x}`} cx={x} cy={y} r="1.6" fill="#fff" opacity=".8" />
      ))}
      <path
        d="M0 190 Q90 150 180 178 Q270 150 360 182 Q440 160 520 176 L520 300 L0 300 Z"
        fill="#7b3b4f"
        opacity=".75"
      />
      <path d="M0 206 Q130 186 260 204 Q390 186 520 200 L520 300 L0 300 Z" fill="#5a2a3d" opacity=".8" />
      <path d="M0 232 Q260 214 520 232 L520 300 L0 300 Z" fill={url("ground")} />
      <g stroke="#6b3a1c" strokeWidth="4" strokeLinecap="round">
        {[20, 70, 120, 450, 500].map((x) => (
          <line key={x} x1={x} y1="206" x2={x} y2="236" />
        ))}
        <line x1="10" y1="214" x2="130" y2="212" />
        <line x1="10" y1="226" x2="130" y2="224" />
        <line x1="440" y1="214" x2="515" y2="212" />
        <line x1="440" y1="226" x2="515" y2="224" />
      </g>
      <ellipse cx="300" cy="272" rx="150" ry="10" fill="#5a3216" opacity=".35" />

      {/* The horse: a palomino standing side-on, facing left toward Sabo */}
      <g>
        <path
          d="M268 186 Q262 150 300 140 L390 136 Q430 136 440 166 Q446 196 420 204 L300 208 Q272 206 268 186 Z"
          fill={url("coat")}
        />
        {/* legs */}
        <path d="M292 200 L288 262 L300 262 L304 204 Z" fill={url("coat")} />
        <path d="M314 204 L314 264 L326 264 L326 204 Z" fill="#d9a35a" />
        <path d="M400 200 L398 262 L410 262 L414 198 Z" fill={url("coat")} />
        <path d="M420 196 L428 260 L440 260 L432 190 Z" fill="#d9a35a" />
        {[288, 314, 398, 428].map((x) => (
          <rect key={x} x={x - 1} y="258" width="14" height="8" rx="2" fill="#3b2412" />
        ))}
        {/* neck and head */}
        <path d="M300 146 Q282 110 262 90 L244 104 Q262 130 272 176 Z" fill={url("coat")} />
        <path
          d="M262 84 Q250 70 232 74 Q214 80 204 102 Q199 118 212 123 Q226 126 238 116 Q252 106 264 100 Z"
          fill={url("coat")}
        />
        <ellipse cx="210" cy="114" rx="8" ry="7" fill="#b9783a" />
        <ellipse cx="207" cy="112" rx="1.8" ry="2.4" fill="#3b2412" />
        <path d="M212 121 Q220 124 228 120" stroke="#8a5527" strokeWidth="1.5" fill="none" />
        <ellipse cx="242" cy="88" rx="4.2" ry="4.8" fill="#2a1a0c" />
        <circle cx="240.6" cy="86.4" r="1.5" fill="#fff" />
        <path d="M236 82 Q242 79 248 83" stroke="#8a5527" strokeWidth="1.4" fill="none" />
        <path d="M252 74 L254 56 L262 74 Z" fill="#c98a3e" />
        <path d="M260 76 L266 60 L270 80 Z" fill="#b9783a" />
        <path d="M244 76 Q228 90 212 106 L216 108 Q230 94 248 80 Z" fill="#fff6dc" />
        {/* mane and tail */}
        <path d="M258 78 Q276 88 290 112 Q300 128 304 146 Q288 132 280 118 Q270 100 256 92 Z" fill={url("mane")} />
        <path d="M262 76 Q252 70 248 82 Q256 80 262 84 Z" fill={url("mane")} />
        <path d="M438 152 Q470 160 468 204 Q466 226 456 236 Q458 206 448 184 Q444 170 436 164 Z" fill={url("mane")} />
        {/* bridle and saddle */}
        <path d="M212 102 Q222 112 236 110 M250 80 L232 112" stroke="#7a2a1a" strokeWidth="3" fill="none" />
        <circle cx="236" cy="110" r="2.6" fill="#e8c35a" />
        <path d="M330 140 Q356 128 382 140 L378 168 Q356 174 334 168 Z" fill="#7a3b1c" />
        <path d="M326 168 Q356 178 386 168 L384 178 Q356 188 328 178 Z" fill="#d7263d" />
        <path d="M350 132 Q356 120 364 132" stroke="#5a2a12" strokeWidth="5" fill="none" />
      </g>

      {/* Sabo */}
      <g>
        {/* reins from her hand to the bridle */}
        <path d="M176 172 Q200 150 234 112" stroke="#7a2a1a" strokeWidth="2.5" fill="none" />
        {/* hair behind */}
        <path d="M108 92 Q100 150 116 188 L170 188 Q182 150 172 92 Z" fill={url("hair")} />
        <path
          d="M112 110 Q108 150 120 182 M168 110 Q174 150 164 182"
          stroke="#fff3c4"
          strokeWidth="2"
          fill="none"
          opacity=".7"
        />
        {/* legs and boots */}
        <path d="M122 196 L118 254 L134 254 L140 200 Z" fill="#2c3e66" />
        <path d="M146 200 L150 254 L166 254 L160 196 Z" fill="#33477a" />
        <path d="M130 204 L126 250 M154 204 L158 250" stroke="#4a6aa8" strokeWidth="1" />
        <path d="M114 244 L136 244 L138 266 L106 266 Q104 254 114 244 Z" fill="#6b3a1c" />
        <path d="M148 244 L168 244 L178 266 L146 266 Z" fill="#6b3a1c" />
        <rect x="130" y="264" width="8" height="5" fill="#3b2412" />
        <rect x="146" y="264" width="8" height="5" fill="#3b2412" />
        <path d="M116 250 Q124 254 132 250 M152 250 Q160 254 166 250" stroke="#e8c35a" strokeWidth="1.2" fill="none" />
        {/* body: denim shirt, belt, bandana */}
        <path d="M114 126 Q140 116 166 126 L172 200 L110 200 Z" fill={url("denim")} />
        <rect x="110" y="190" width="62" height="10" fill="#5a2a12" />
        <rect x="134" y="189" width="14" height="12" rx="2" fill="#e9c46a" />
        <path d="M126 124 L140 146 L154 124 Z" fill="#d7263d" />
        <path d="M120 124 L130 134 L134 124 Z M160 124 L150 134 L146 124 Z" fill="#244b88" />
        {[156, 168, 180].map((y) => (
          <circle key={y} cx="140" cy={y} r="1.6" fill="#e6edf7" />
        ))}
        <path d="M118 150 H134 V160 H118 Z M146 150 H162 V160 H146 Z" fill="none" stroke="#244b88" strokeWidth="1.4" />
        <path d="M140 146 V188" stroke="#244b88" strokeWidth="1" />
        {/* arms: one on her hip, one holding the reins */}
        <path d="M114 130 Q98 152 104 176 Q110 184 118 176 Q114 158 122 140 Z" fill={url("denim")} />
        <circle cx="112" cy="178" r="6" fill="#fbe0c8" />
        <path d="M166 130 Q182 148 178 170 L170 172 Q170 154 158 140 Z" fill={url("denim")} />
        <circle cx="176" cy="172" r="6" fill="#fbe0c8" />
        {/* neck and face */}
        <rect x="134" y="108" width="12" height="16" fill="#f3c9a6" />
        <ellipse cx="140" cy="94" rx="22" ry="24" fill="#fbe0c8" />
        <path
          d="M118 90 Q122 66 140 68 Q160 66 164 90 Q154 80 146 82 Q140 78 132 82 Q124 80 118 90 Z"
          fill={url("hair")}
        />
        <path d="M116 88 Q110 116 118 134 L112 134 Q104 112 112 86 Z" fill={url("hair")} />
        <path d="M164 88 Q170 116 162 134 L168 134 Q176 112 168 86 Z" fill={url("hair")} />
        {/* big anime eyes, blush, smile */}
        <ellipse cx="131" cy="96" rx="5.6" ry="7.2" fill="#fff" />
        <ellipse cx="150" cy="96" rx="5.6" ry="7.2" fill="#fff" />
        <ellipse cx="131.6" cy="97.2" rx="3.8" ry="5.2" fill="#2a7de1" />
        <ellipse cx="150.6" cy="97.2" rx="3.8" ry="5.2" fill="#2a7de1" />
        <circle cx="131.8" cy="98" r="2.2" fill="#0b1a33" />
        <circle cx="150.8" cy="98" r="2.2" fill="#0b1a33" />
        <circle cx="130.2" cy="95.4" r="1.4" fill="#fff" />
        <circle cx="149.2" cy="95.4" r="1.4" fill="#fff" />
        <path d="M125 87 Q131 84 136 87 M145 87 Q150 84 156 87" stroke="#3b2412" strokeWidth="1.6" fill="none" />
        <ellipse cx="125" cy="106" rx="4" ry="2.2" fill="#ff8fa3" opacity=".55" />
        <ellipse cx="156" cy="106" rx="4" ry="2.2" fill="#ff8fa3" opacity=".55" />
        <path d="M139 103 L140 105 L141 103" stroke="#d9a886" strokeWidth="1" fill="none" />
        <path d="M134 108 Q140 114 146 108" stroke="#b5485c" strokeWidth="2" fill="none" strokeLinecap="round" />
        {/* cowboy hat, as in the avatar: upturned brim, pinched crown, dark band, gold concho */}
        <g transform="translate(0 -6)">
          <path
            d="M90 82 Q96 70 114 75 Q140 84 166 75 Q184 70 190 82 Q172 93 140 93 Q108 93 90 82 Z"
            fill="#7a4a22"
            stroke="#4a2a10"
            strokeWidth="1.2"
          />
          <path
            d="M116 78 Q113 47 126 45 Q133 51 140 48 Q147 51 154 45 Q167 47 164 78 Q140 85 116 78 Z"
            fill="#9a6232"
            stroke="#4a2a10"
            strokeWidth="1.2"
          />
          <path d="M140 48 Q138 62 140 76" stroke="#7a4a22" strokeWidth="1.5" fill="none" />
          <path d="M116 71 Q140 78 164 71 L165 78 Q140 85 115 78 Z" fill="#3b2412" />
          <circle cx="140" cy="79" r="2.6" fill="#e8c35a" />
        </g>
      </g>
    </svg>
  );
}
