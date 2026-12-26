import { cn } from "@/lib/utils";

const TARGET_RINGS = [
  { ring: 1, r: 220, fill: "#f8fafc", stroke: "#18181b", strokeWidth: 3 },
  { ring: 2, r: 196, fill: "#ffffff", stroke: "#e2e8f0", strokeWidth: 1.5 },
  { ring: 3, r: 172, fill: "#18181b", stroke: "#27272a", strokeWidth: 1.5 },
  { ring: 4, r: 148, fill: "#09090b", stroke: "#3f3f46", strokeWidth: 1.5 },
  { ring: 5, r: 124, fill: "#0284c7", stroke: "#0369a1", strokeWidth: 1.5 },
  { ring: 6, r: 100, fill: "#0ea5e9", stroke: "#38bdf8", strokeWidth: 1.5 },
  { ring: 7, r: 76, fill: "#dc2626", stroke: "#991b1b", strokeWidth: 1.5 },
  { ring: 8, r: 54, fill: "#ef4444", stroke: "#f87171", strokeWidth: 1.5 },
  { ring: 9, r: 34, fill: "#facc15", stroke: "#eab308", strokeWidth: 1.5 },
] as const;

interface ArcheryTargetSvgProps {
  idPrefix: string;
  className?: string;
  hasStruck?: boolean;
  /** When true, applies the full-screen -> compact spin-shrink intro animation */
  animateIntro?: boolean;
  /** When true, runs the ballistic flight + twang animation on arrow arrival */
  animateArrow?: boolean;
  /** Scales the board directly without animation (used by the docked static icon) */
  boardScale?: number;
  /** Shows concentric shockwaves upon impact */
  showShockwave?: boolean;
}

export function ArcheryTargetSvg({
  idPrefix,
  className,
  hasStruck = true,
  animateIntro = false,
  animateArrow = false,
  boardScale = 0.55,
  showShockwave = false,
}: ArcheryTargetSvgProps) {
  const uid = (suffix: string) => `${idPrefix}-${suffix}`;

  return (
    <svg
      viewBox="0 0 600 600"
      shapeRendering="geometricPrecision"
      className={cn("overflow-visible", className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={uid("ArrowShaft")} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#27272a" />
          <stop offset="35%" stopColor="#52525b" />
          <stop offset="70%" stopColor="#18181b" />
          <stop offset="100%" stopColor="#09090b" />
        </linearGradient>
        <linearGradient id={uid("ArrowShadow")} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#09090b" stopOpacity="0.28" />
          <stop offset="75%" stopColor="#09090b" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#09090b" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Crisp Concentric Target Board Rings */}
      <g
        className={cn(animateIntro && "animate-target-big-spin-shrink will-change-transform")}
        style={
          animateIntro
            ? undefined
            : {
                transform: `scale(${boardScale})`,
                transformOrigin: "300px 300px",
              }
        }
      >
        <g className={cn(animateArrow && hasStruck && "animate-board-recoil")}>
          {TARGET_RINGS.map((ring) => (
            <circle
              key={ring.ring}
              cx="300"
              cy="300"
              r={ring.r}
              fill={ring.fill}
              stroke={ring.stroke}
              strokeWidth={ring.strokeWidth}
            />
          ))}

          {/* Center 10-score Black Bullseye Point */}
          <circle
            cx="300"
            cy="300"
            r="16"
            fill="#09090b"
            stroke={hasStruck ? "#facc15" : "#27272a"}
            strokeWidth={hasStruck ? "2.5" : "1.5"}
          />
          <circle cx="300" cy="300" r="2.6" fill="#27272a" />
        </g>
      </g>

      {/* Impact shockwave ripples */}
      {showShockwave && hasStruck && (
        <g>
          <circle
            cx="300"
            cy="300"
            r="18"
            fill="none"
            stroke="#09090b"
            strokeWidth="2.8"
            className="animate-shockwave"
          />
          <circle
            cx="300"
            cy="300"
            r="18"
            fill="none"
            stroke="#eab308"
            strokeWidth="2"
            className="animate-shockwave-delayed"
          />
        </g>
      )}

      {/* Symmetrical arrow embedded dead-center at (300, 300) */}
      {hasStruck && (
        <g transform="translate(300, 300) rotate(-38)">
          <g
            data-testid={animateArrow ? "archery-arrow" : undefined}
            className={cn(animateArrow && "animate-arrow-strike")}
          >
            <g className={cn(animateArrow && "animate-arrow-twang")}>
              <polygon points="0,0 108,22 106,27 0,3" fill={`url(#${uid("ArrowShadow")})`} />
              <ellipse
                cx="1"
                cy="0"
                rx="2.4"
                ry="3.4"
                fill="#09090b"
                stroke="#52525b"
                strokeWidth="0.7"
              />
              <polygon points="0,0 13,-3.2 13,3.2" fill="#a1a1aa" />
              <polygon points="0,0 13,0 13,3.2" fill="#52525b" />
              <rect
                x="12"
                y="-2.6"
                width="148"
                height="5.2"
                rx="1.5"
                fill={`url(#${uid("ArrowShaft")})`}
              />
              <path
                d="M 122,-2.6 L 132,-13 L 155,-11.5 L 151,-2.6 Z"
                fill="#e11d8a"
                stroke="#ffffff"
                strokeWidth="0.8"
                strokeLinejoin="round"
              />
              <path
                d="M 122,2.6 L 132,13 L 155,11.5 L 151,2.6 Z"
                fill="#7c3aed"
                stroke="#ffffff"
                strokeWidth="0.8"
                strokeLinejoin="round"
              />
              <path
                d="M 158,-3 L 166,-2.2 L 164,0 L 166,2.2 L 158,3 Z"
                fill="#e11d8a"
                stroke="#ffffff"
                strokeWidth="0.6"
                strokeLinejoin="round"
              />
            </g>
          </g>
        </g>
      )}
    </svg>
  );
}
