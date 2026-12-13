/**
 * Built-in illustration for the painting-tours invitation: an easel on a hillside at sunset,
 * painting the landscape in front of it. Drawn in black and gold so it needs no photo licence.
 */
export function PaintingInNatureArt({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 260" className={className} role="img" aria-label="An easel painting a sunset landscape" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="pin-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#120f08" />
          <stop offset="0.55" stopColor="#3a2a0c" />
          <stop offset="1" stopColor="#8a6a1c" />
        </linearGradient>
        <radialGradient id="pin-sun" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#f6dc86" />
          <stop offset="0.6" stopColor="#d4af37" />
          <stop offset="1" stopColor="#d4af37" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="pin-water" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d4af37" stopOpacity="0.35" />
          <stop offset="1" stopColor="#111" stopOpacity="0.9" />
        </linearGradient>
      </defs>
      <rect width="400" height="260" fill="url(#pin-sky)" />
      <circle cx="270" cy="128" r="58" fill="url(#pin-sun)" />
      <circle cx="270" cy="128" r="26" fill="#f3d675" />
      {/* distant mountains */}
      <path d="M0 150 L60 105 L105 135 L160 88 L215 130 L260 110 L320 140 L370 100 L400 120 L400 170 L0 170 Z" fill="#1d160a" opacity="0.85" />
      <path d="M0 165 L70 132 L130 158 L190 126 L250 160 L310 138 L400 162 L400 180 L0 180 Z" fill="#0f0c07" />
      {/* lake with sun reflection */}
      <rect y="168" width="400" height="34" fill="url(#pin-water)" />
      <g stroke="#f3d675" strokeLinecap="round" opacity="0.8">
        <line x1="250" y1="176" x2="290" y2="176" strokeWidth="2" />
        <line x1="256" y1="184" x2="284" y2="184" strokeWidth="1.6" />
        <line x1="262" y1="192" x2="278" y2="192" strokeWidth="1.2" />
      </g>
      {/* foreground hill and trees */}
      <path d="M0 200 Q120 178 230 196 T400 194 L400 260 L0 260 Z" fill="#070605" />
      <g fill="#070605">
        <path d="M352 200 l-14 -46 l-14 46 Z" />
        <path d="M372 202 l-11 -34 l-11 34 Z" />
        <path d="M30 206 l-10 -30 l-10 30 Z" />
      </g>
      {/* easel with the painting in progress */}
      <g stroke="#d4af37" strokeWidth="3" strokeLinecap="round">
        <line x1="112" y1="250" x2="140" y2="128" />
        <line x1="168" y1="250" x2="140" y2="128" />
        <line x1="140" y1="150" x2="146" y2="250" />
        <line x1="108" y1="212" x2="172" y2="212" />
      </g>
      <rect x="104" y="136" width="72" height="56" fill="#f4ecd8" stroke="#d4af37" strokeWidth="3" />
      <rect x="110" y="142" width="60" height="44" fill="#3a2a0c" />
      <circle cx="152" cy="160" r="8" fill="#f3d675" />
      <path d="M110 172 L126 160 L138 168 L152 156 L170 170 L170 186 L110 186 Z" fill="#0f0c07" />
      <line x1="110" y1="176" x2="170" y2="176" stroke="#d4af37" strokeWidth="1.5" opacity="0.7" />
      {/* brush strokes in the air */}
      <path d="M190 150 q18 -14 36 -6" stroke="#d4af37" strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.7" />
      <path d="M196 162 q14 -10 30 -4" stroke="#d4af37" strokeWidth="1.5" fill="none" strokeLinecap="round" opacity="0.5" />
    </svg>
  );
}
