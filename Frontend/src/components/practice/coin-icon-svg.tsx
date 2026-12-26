export function CoinIconSvg({
  idPrefix = "rankup-coin",
  className = "size-4.5 shrink-0",
}: {
  idPrefix?: string;
  className?: string;
}) {
  const outerId = `${idPrefix}-outer`;
  const innerId = `${idPrefix}-inner`;

  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={outerId} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#fde047" />
          <stop offset="55%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#b45309" />
        </linearGradient>
        <linearGradient id={innerId} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="55%" stopColor="#fbbf24" />
          <stop offset="100%" stopColor="#d97706" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="10.5" fill={`url(#${outerId})`} />
      <circle
        cx="12"
        cy="12"
        r="8"
        fill={`url(#${innerId})`}
        stroke="#b45309"
        strokeOpacity="0.45"
        strokeWidth="0.8"
      />
      <path
        d="M6.5 8.5a7 7 0 0 1 7.8-2.6"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.55"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M12 7.4 13.3 10.6 16.6 12 13.3 13.4 12 16.6 10.7 13.4 7.4 12 10.7 10.6 Z"
        fill="#92400e"
        fillOpacity="0.65"
      />
    </svg>
  );
}
