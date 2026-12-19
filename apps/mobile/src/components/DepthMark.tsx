interface DepthMarkProps {
  className?: string;
}

/**
 * Isometric stacked-layer DEPTH emblem matching DEPTH_PRD.pdf (cyan -> indigo -> violet).
 */
export function DepthMark({ className = "h-7 w-7" }: DepthMarkProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M16 4L28 10.5L16 17L4 10.5L16 4Z"
        fill="var(--depth-source)"
        fillOpacity="0.95"
      />
      <path
        d="M4 16L16 22.5L28 16"
        stroke="var(--depth-action)"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity="0.9"
      />
      <path
        d="M4 21.5L16 28L28 21.5"
        stroke="var(--depth-action-fill)"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
