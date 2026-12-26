interface NavIconProps {
  active?: boolean;
  className?: string;
}

export function HomeTabIcon({ active = false, className = "size-5" }: NavIconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M3.75 10.35a2 2 0 0 1 .76-1.57l6.25-4.96a2 2 0 0 1 2.48 0l6.25 4.96a2 2 0 0 1 .76 1.57v7.9a2.5 2.5 0 0 1-2.5 2.5h-11.5a2.5 2.5 0 0 1-2.5-2.5v-7.9Z"
        fill={active ? "currentColor" : "none"}
        fillOpacity={active ? 0.18 : 0}
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9.5 20.75v-5.25a2.5 2.5 0 0 1 5 0v5.25"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function TrickBitsTabIcon({ active = false, className = "size-5" }: NavIconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M13.3 2.75 5.45 12.6a.75.75 0 0 0 .59 1.22H11l-1.2 7.43a.5.5 0 0 0 .88.4l8.02-10.1a.75.75 0 0 0-.59-1.22h-4.96l.98-7.18a.5.5 0 0 0-.83-.4Z"
        fill={active ? "currentColor" : "none"}
        fillOpacity={active ? 0.2 : 0}
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function RankieeTabIcon({ active = false, className = "size-5.5" }: NavIconProps) {
  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ opacity: active ? 1 : 0.94 }}
    >
      {/* Cute azure mascot silhouette matching reference with twin top-right spikes */}
      <path
        d="M53 18.5 L68.5 7.5 Q73.5 4.5 75.5 10.5 L78.5 21 L89 27.5 Q94.5 31 89.5 35 L81.5 40.5 C86 53 84 69 74 79 C62 91 40 93 26 83 C11 72 9 50 18 35 C25 22 39 15 53 18.5 Z"
        fill="#3e84ff"
      />
      {/* Left winking arch eye */}
      <path
        d="M29.5 51 Q35.5 42 42 50"
        stroke="#ffffff"
        strokeWidth="7.2"
        strokeLinecap="round"
        fill="none"
      />
      {/* Right oval eye */}
      <ellipse cx="62.5" cy="48" rx="4.9" ry="7.8" transform="rotate(8 62.5 48)" fill="#ffffff" />
      {/* Wide smiling mouth */}
      <path
        d="M36.5 64.5 Q50 67 62.5 62 C65 61 65.5 63.5 64 66.5 C59 76 43 78.5 36.5 67.5 C35 65 35.5 64.2 36.5 64.5 Z"
        fill="#ffffff"
      />
    </svg>
  );
}

export function TestsTabIcon({ active = false, className = "size-5" }: NavIconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <rect
        x="4.75"
        y="4.25"
        width="14.5"
        height="16.5"
        rx="3"
        fill={active ? "currentColor" : "none"}
        fillOpacity={active ? 0.16 : 0}
        stroke="currentColor"
        strokeWidth="1.85"
      />
      <path
        d="M9 4.25V3.5A1.25 1.25 0 0 1 10.25 2.25h3.5A1.25 1.25 0 0 1 15 3.5v.75"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
      />
      <path
        d="m8.75 11.4 2 2 4.5-4.5M8.75 16.5h6.5"
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function NotebooksTabIcon({ active = false, className = "size-5" }: NavIconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={className}>
      <path
        d="M12 6.2c-1.8-1.4-4.65-1.95-7.25-1.45a1.5 1.5 0 0 0-1.25 1.48v10.9a1.5 1.5 0 0 0 1.75 1.48c2.35-.4 4.85.15 6.75 1.44 1.9-1.29 4.4-1.84 6.75-1.44a1.5 1.5 0 0 0 1.75-1.48V6.23a1.5 1.5 0 0 0-1.25-1.48c-2.6-.5-5.45.05-7.25 1.45Z"
        fill={active ? "currentColor" : "none"}
        fillOpacity={active ? 0.16 : 0}
        stroke="currentColor"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M12 6.4v13.45" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" />
    </svg>
  );
}
