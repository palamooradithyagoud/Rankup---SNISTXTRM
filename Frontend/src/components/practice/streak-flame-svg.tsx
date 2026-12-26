interface StreakFlameSvgProps {
  idPrefix: string;
  className?: string;
}

/**
 * Animated 3-layer streak flame vector matching the streak hero reference.
 */
export function StreakFlameSvg({ idPrefix, className = "size-20" }: StreakFlameSvgProps) {
  const outerId = `${idPrefix}-outer`;
  const midId = `${idPrefix}-mid`;
  const coreId = `${idPrefix}-core`;

  return (
    <svg viewBox="0 0 120 120" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={outerId} x1="0.5" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor="#ff7b00" />
          <stop offset="55%" stopColor="#ff5500" />
          <stop offset="100%" stopColor="#e83214" />
        </linearGradient>
        <linearGradient id={midId} x1="0.5" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor="#ffd426" />
          <stop offset="58%" stopColor="#ffa200" />
          <stop offset="100%" stopColor="#ff7b00" />
        </linearGradient>
        <linearGradient id={coreId} x1="0.5" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor="#fffce8" />
          <stop offset="55%" stopColor="#fff394" />
          <stop offset="100%" stopColor="#ffe140" />
        </linearGradient>
      </defs>

      <ellipse
        cx="29"
        cy="33"
        rx="1.6"
        ry="3"
        transform="rotate(-36 29 33)"
        fill="#ff7a14"
        className="animate-flame-spark"
      />
      <circle
        cx="91"
        cy="25"
        r="1.5"
        fill="#ff9130"
        className="animate-flame-spark [animation-delay:0.8s]"
      />

      <g className="animate-flame-outer">
        <path
          fill={`url(#${outerId})`}
          d="M 60 109 C 34 109 21 91 25 69 C 29 48 49 34 61 16 C 66 29 70 43 75 54 C 77 47 76 40 73 35 C 91 48 100 66 95 85 C 90 101 76 109 60 109 Z"
        />
      </g>

      <g className="animate-flame-mid">
        <path
          fill={`url(#${midId})`}
          d="M 60 105 C 42 105 34 92 37 76 C 40 59 52 46 60 32 C 64 43 68 54 71 62 C 73 57 72 51 70 47 C 81 57 86 71 83 86 C 80 98 71 105 60 105 Z"
        />
      </g>

      <g className="animate-flame-core">
        <path
          fill={`url(#${coreId})`}
          d="M 60 101 C 49 101 44 92 46 80 C 48 68 54 58 60 50 C 66 58 72 68 74 80 C 76 92 71 101 60 101 Z"
        />
      </g>
    </svg>
  );
}
