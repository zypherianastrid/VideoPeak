interface LogoProps {
  size?: number;
  className?: string;
}

/** Pure transparent Vistra geometric app icon derived from rebrand/vistra-app-icon.svg. */
export function VistraAppIcon({ size = 20, className }: LogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="Vistra"
    >
      <path fill="#00B4FF" d="M10 22 H42 L50 37 H39.7 L27.6 30 V55 Z" />
      <path fill="#00B4FF" d="M31 39 Q31 36 33.6 37.5 L50.9 47.5 Q53.5 49 50.9 50.5 L33.6 60.5 Q31 62 31 59 Z" />
      <path fill="#1B3B8F" d="M32.9 65 L45.2 58 L58 82 H42 Z" />
      <path
        fill="#FF2E63"
        fillRule="evenodd"
        d="M58 22 H90 L58 82 L50 67 L66 37 H50 Z M67 26 V29 H77 L70.6 41 H74 L82 26 Z"
      />
    </svg>
  );
}

interface WordmarkProps {
  height?: number;
  className?: string;
}

/** Vistra horizontal wordmark lockup adapting typography from rebrand/vistra-logo-and-text.svg. */
export function VistraWordmark({ height = 44, className }: WordmarkProps) {
  const width = Math.round((360 / 100) * height);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 360 100"
      width={width}
      height={height}
      className={className}
      role="img"
      aria-label="Vistra"
    >
      <path fill="#00B4FF" d="M10 22 H42 L50 37 H39.7 L27.6 30 V55 Z" />
      <path fill="#00B4FF" d="M31 39 Q31 36 33.6 37.5 L50.9 47.5 Q53.5 49 50.9 50.5 L33.6 60.5 Q31 62 31 59 Z" />
      <path fill="#1B3B8F" d="M32.9 65 L45.2 58 L58 82 H42 Z" />
      <path
        fill="#FF2E63"
        fillRule="evenodd"
        d="M58 22 H90 L58 82 L50 67 L66 37 H50 Z M67 26 V29 H77 L70.6 41 H74 L82 26 Z"
      />
      <text
        x="108"
        y="56"
        fill="var(--color-text-primary)"
        fontFamily="'Segoe UI', 'Inter', 'SF Pro Display', system-ui, -apple-system, sans-serif"
        fontSize="36"
        fontWeight="800"
        letterSpacing="4"
      >
        VISTRA
      </text>
      <text
        x="110"
        y="78"
        fill="var(--color-text-muted)"
        fontFamily="'Segoe UI', 'Inter', 'SF Pro Display', system-ui, -apple-system, sans-serif"
        fontSize="12.5"
        fontWeight="600"
        letterSpacing="3.2"
      >
        MEDIA PLAYER
      </text>
    </svg>
  );
}
