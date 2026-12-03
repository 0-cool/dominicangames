import { useId } from 'react';
import type { TriviaCategory } from '@sd/shared';

/**
 * Original vector art for ¿Qué tan dominicano eres? (drawn for DominicanGames, no third-party artwork): a Caribbean
 * sunset over a colonial street with a palm, a güira and a tambora, and a big question mark in the colours of the
 * Dominican flag. Category icons are simple line drawings.
 */
export function TriviaHeroArt({ className }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 640 360" className={className} role="img" aria-label="Atardecer caribeño sobre una calle colonial, con una palma, una güira, una tambora y un gran signo de interrogación">
      <defs>
        <linearGradient id={`${id}sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1b2a6b" />
          <stop offset="0.55" stopColor="#c8476a" />
          <stop offset="1" stopColor="#ffb25c" />
        </linearGradient>
        <linearGradient id={`${id}sea`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1fa3b0" />
          <stop offset="1" stopColor="#0b4f6c" />
        </linearGradient>
        <radialGradient id={`${id}sun`}>
          <stop offset="0" stopColor="#fff2b0" />
          <stop offset="1" stopColor="#ffb347" />
        </radialGradient>
      </defs>
      <rect width="640" height="360" fill={`url(#${id}sky)`} />
      <circle cx="455" cy="205" r="62" fill={`url(#${id}sun)`} opacity="0.95" />
      <rect y="232" width="640" height="128" fill={`url(#${id}sea)`} />
      {[248, 268, 290, 314].map((y, i) => (
        <path key={y} d={`M${300 + i * 20} ${y} h${150 - i * 18}`} stroke="#ffe3a3" strokeWidth="3" strokeLinecap="round" opacity={0.6 - i * 0.1} />
      ))}
      {/* colonial facade */}
      <g>
        <path d="M0 120 h230 v240 H0z" fill="#f2c46d" />
        <path d="M0 112 h238 v14 H0z" fill="#d68a3c" />
        {[18, 92, 166].map((x) => (
          <g key={x}>
            <path d={`M${x} 360 v-74 a26 26 0 0 1 52 0 v74z`} fill="#7b3b2a" />
            <path d={`M${x + 4} 360 v-72 a22 22 0 0 1 44 0 v72z`} fill="#2a1b3d" opacity="0.55" />
            <rect x={x + 6} y="150" width="40" height="52" rx="3" fill="#2d6fb5" />
            <path d={`M${x + 26} 150 v52`} stroke="#f2c46d" strokeWidth="3" />
            <rect x={x - 2} y="200" width="56" height="8" fill="#5a3a24" />
            {[0, 1, 2, 3, 4, 5].map((k) => (
              <path key={k} d={`M${x + 1 + k * 10} 208 v14`} stroke="#5a3a24" strokeWidth="2.5" />
            ))}
            <rect x={x - 2} y="220" width="56" height="4" fill="#5a3a24" />
          </g>
        ))}
        <path d="M20 128 c20 -10 40 10 60 0 s40 10 60 0 s40 10 70 0" stroke="#e8364f" strokeWidth="5" fill="none" />
      </g>
      {/* palm */}
      <g>
        <path d="M560 360 C552 300 548 250 566 200" stroke="#5b3a21" strokeWidth="11" fill="none" strokeLinecap="round" />
        {[
          'M566 200 C530 180 505 190 488 214',
          'M566 200 C540 160 515 158 494 168',
          'M566 200 C576 160 600 150 622 158',
          'M566 200 C600 186 624 196 636 222',
          'M566 200 C566 170 556 150 538 140',
        ].map((d) => (
          <path key={d} d={d} stroke="#1f7a43" strokeWidth="9" fill="none" strokeLinecap="round" />
        ))}
        <circle cx="560" cy="206" r="6" fill="#7b5a2a" />
        <circle cx="571" cy="208" r="6" fill="#7b5a2a" />
      </g>
      {/* güira and tambora */}
      <g transform="translate(250 268) rotate(-18)">
        <rect x="0" y="0" width="92" height="26" rx="13" fill="#c9ced8" />
        {Array.from({ length: 13 }, (_, k) => (
          <path key={k} d={`M${8 + k * 6.3} 4 v18`} stroke="#8b93a5" strokeWidth="2" />
        ))}
        <path d="M92 13 h20" stroke="#c9ced8" strokeWidth="6" strokeLinecap="round" />
      </g>
      <g transform="translate(380 282)">
        <ellipse cx="0" cy="30" rx="16" ry="34" fill="#f3e6c8" />
        <rect x="0" y="-4" width="96" height="68" fill="#a5512b" />
        <path d="M0 -4 L24 64 L48 -4 L72 64 L96 -4" stroke="#f3e6c8" strokeWidth="3" fill="none" />
        <ellipse cx="96" cy="30" rx="16" ry="34" fill="#f3e6c8" stroke="#7b3b2a" strokeWidth="3" />
      </g>
      {/* question mark in the colours of the flag */}
      <g transform="translate(300 40)">
        <path d="M0 70 C0 18 46 0 78 0 C120 0 150 26 150 62 C150 100 112 112 96 128 C88 136 86 146 86 160" stroke="#ffffff" strokeWidth="44" fill="none" strokeLinecap="round" />
        <path d="M0 70 C0 18 46 0 78 0 C120 0 150 26 150 62" stroke="#1f4fb4" strokeWidth="30" fill="none" strokeLinecap="round" />
        <path d="M150 62 C150 100 112 112 96 128 C88 136 86 146 86 160" stroke="#e8364f" strokeWidth="30" fill="none" strokeLinecap="round" />
        <circle cx="86" cy="208" r="22" fill="#ffffff" />
        <circle cx="86" cy="208" r="15" fill="#1f4fb4" />
      </g>
    </svg>
  );
}

const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

/** Line icon for each question category. */
export function CategoryIcon({ category, className }: { category: TriviaCategory; className?: string }) {
  const body = (() => {
    switch (category) {
      case 'gastronomia': // plate with rice, beans and meat
        return (
          <>
            <ellipse cx="12" cy="14" rx="9" ry="5" {...P} />
            <path d="M6 13c1.5-3 4-3 5 0M12 12.5c1-2 3-2.5 4.5 0" {...P} />
            <path d="M4 7c2-3 5-3 7 0" {...P} />
          </>
        );
      case 'expresiones': // speech bubble with "!"
        return (
          <>
            <path d="M4 5h16v10H10l-4 4v-4H4z" {...P} />
            <path d="M12 8v3M12 13.2v.1" {...P} />
          </>
        );
      case 'musica': // tambora
        return (
          <>
            <ellipse cx="6" cy="12" rx="2.5" ry="5" {...P} />
            <path d="M6 7h12M6 17h12" {...P} />
            <ellipse cx="18" cy="12" rx="2.5" ry="5" {...P} />
            <path d="M8 7l3 10 3-10 3 10" {...P} />
          </>
        );
      case 'deportes': // ball and bat
        return (
          <>
            <circle cx="7" cy="17" r="3" {...P} />
            <path d="M10.5 13.5l8.5-8.5a1.6 1.6 0 0 1 2.2 2.2L12.7 15.7z" {...P} />
          </>
        );
      case 'geografia': // mountain and sun
        return (
          <>
            <path d="M2 19l7-11 4 6 2-3 7 8z" {...P} />
            <circle cx="18" cy="6" r="2" {...P} />
          </>
        );
      case 'tradiciones': // carnival mask with horns
        return (
          <>
            <path d="M5 9c0-2 1-4 2-5 0 2 1 3 2 3h6c1 0 2-1 2-3 1 1 2 3 2 5v3c0 4-3 8-7 8s-7-4-7-8z" {...P} />
            <path d="M8.5 12.5h2M13.5 12.5h2M10 16.5c1.3.8 2.7.8 4 0" {...P} />
          </>
        );
      case 'vida_cotidiana': // guagua
        return (
          <>
            <rect x="3" y="6" width="18" height="10" rx="2" {...P} />
            <path d="M3 11h18M8 6v5M13 6v5" {...P} />
            <circle cx="7.5" cy="17.5" r="1.6" {...P} />
            <circle cx="16.5" cy="17.5" r="1.6" {...P} />
          </>
        );
      case 'farandula': // microphone with a star
        return (
          <>
            <rect x="9" y="3" width="6" height="10" rx="3" {...P} />
            <path d="M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6" {...P} />
            <path d="M19.5 3.5l.6 1.3 1.4.2-1 1 .2 1.4-1.2-.7-1.2.7.2-1.4-1-1 1.4-.2z" {...P} strokeWidth={1.2} />
          </>
        );
      case 'historia': // colonial arch and columns
        return (
          <>
            <path d="M3 20h18M4 9h16L12 4z" {...P} />
            <path d="M6 9v11M18 9v11M9.5 20v-5a2.5 2.5 0 0 1 5 0v5" {...P} />
          </>
        );
    }
  })();
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      {body}
    </svg>
  );
}
