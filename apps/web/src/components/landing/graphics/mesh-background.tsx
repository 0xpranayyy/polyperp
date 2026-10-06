export function MeshBackground({ className = '' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={`absolute inset-0 w-full h-full pointer-events-none ${className}`}
      xmlns="http://www.w3.org/2000/svg"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <linearGradient id="mesh-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="white" stopOpacity="0.04" />
          <stop offset="50%" stopColor="white" stopOpacity="0.01" />
          <stop offset="100%" stopColor="white" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="mesh-glow" cx="50%" cy="30%" r="60%">
          <stop offset="0%" stopColor="#00e676" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#00e676" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="100%" height="100%" fill="url(#mesh-glow)" />
      {Array.from({ length: 12 }).map((_, i) => (
        <line
          key={`v-${i}`}
          x1={`${(i + 1) * 8.33}%`}
          y1="0"
          x2={`${(i + 1) * 8.33}%`}
          y2="100%"
          stroke="white"
          strokeOpacity="0.03"
          strokeWidth="1"
        />
      ))}
      {Array.from({ length: 8 }).map((_, i) => (
        <line
          key={`h-${i}`}
          x1="0"
          y1={`${(i + 1) * 12.5}%`}
          x2="100%"
          y2={`${(i + 1) * 12.5}%`}
          stroke="white"
          strokeOpacity="0.03"
          strokeWidth="1"
        />
      ))}
      <rect width="100%" height="100%" fill="url(#mesh-fade)" />
    </svg>
  );
}
