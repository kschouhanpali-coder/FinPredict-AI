interface BrandLogoProps {
  size?: number;
  className?: string;
}

export function BrandLogo({ size = 40, className = '' }: BrandLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="FinPredict AI logo"
    >
      <defs>
        <linearGradient id="ssf2-bg" x1="4" y1="2" x2="44" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#135A43" />
          <stop offset="55%" stopColor="#083527" />
          <stop offset="100%" stopColor="#041F17" />
        </linearGradient>
        <linearGradient id="ssf2-ring" x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A7F3D0" stopOpacity="0.9" />
          <stop offset="50%" stopColor="#10B981" stopOpacity="0.4" />
          <stop offset="100%" stopColor="#34D399" stopOpacity="0.75" />
        </linearGradient>
        <linearGradient id="ssf2-curve1" x1="10" y1="36" x2="38" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#059669" />
          <stop offset="55%" stopColor="#34D399" />
          <stop offset="100%" stopColor="#D1FAE5" />
        </linearGradient>
        <linearGradient id="ssf2-curve2" x1="12" y1="14" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#6EE7B7" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#047857" stopOpacity="0.75" />
        </linearGradient>
        <radialGradient id="ssf2-glow" cx="35" cy="13" r="10" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A7F3D0" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Dark emerald jewel squircle with luminous border */}
      <rect width="48" height="48" rx="14" fill="url(#ssf2-bg)" />
      <rect
        x="1"
        y="1"
        width="46"
        height="46"
        rx="13"
        stroke="url(#ssf2-ring)"
        strokeWidth="1.5"
      />

      {/* Ambient glow behind forecast apex */}
      <circle cx="35" cy="13" r="10" fill="url(#ssf2-glow)" />

      {/* Subtle forecast area fill */}
      <path
        d="M11 33C15.5 33 17.5 22 23 22C27.5 22 29.5 16.5 35 13V35H11V33Z"
        fill="#10B981"
        fillOpacity="0.14"
      />

      {/* Secondary ribbon wave forming stylized S depth */}
      <path
        d="M12 19.5C15 14 21 14 24 21C27 28 31 32 37 29.5"
        stroke="url(#ssf2-curve2)"
        strokeWidth="3.2"
        strokeLinecap="round"
      />

      {/* Primary ascending predictive trajectory */}
      <path
        d="M11 33C16.5 33 18.5 21.5 24 21.5C28.5 21.5 30.5 16 35 13"
        stroke="url(#ssf2-curve1)"
        strokeWidth="3.6"
        strokeLinecap="round"
      />

      {/* Crisp forecast apex diamond node */}
      <path
        d="M35 8.5L39 13L35 17.5L31 13L35 8.5Z"
        fill="#ECFDF5"
      />
      <circle cx="11" cy="33" r="2.2" fill="#34D399" />
    </svg>
  );
}
