import React from 'react';

interface AppLogoProps {
  className?: string;
  size?: number;
}

/**
 * AppLogo — Faithful reproduction of the brand logo in the reference image:
 * - Dynamic light mint/spring green outer accent swirl
 * - Sprouting organic growth leaf on top-right with spine vein
 * - Deep emerald teal circular core
 * - Crisp, bold white checkmark
 */
export const AppLogo: React.FC<AppLogoProps> = ({ className = '', size = 42 }) => {
  return (
    <div
      className={`relative flex items-center justify-center flex-shrink-0 transition-transform duration-200 group-hover:scale-105 select-none ${className}`}
      style={{ width: size, height: size }}
    >
      <svg
        viewBox="0 0 52 52"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full drop-shadow-xs"
        aria-hidden="true"
      >
        <defs>
          {/* Leaf Gradient: Fresh Mint to Vibrant Emerald */}
          <linearGradient id="brandLeafGradient" x1="22" y1="6" x2="38" y2="28" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4ADE80" />
            <stop offset="45%" stopColor="#22C55E" />
            <stop offset="100%" stopColor="#059669" />
          </linearGradient>

          {/* Outer Swirl Accent: Soft Light Mint */}
          <linearGradient id="brandSwirlGradient" x1="8" y1="18" x2="30" y2="46" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A7F3D0" />
            <stop offset="40%" stopColor="#34D399" />
            <stop offset="100%" stopColor="#10B981" />
          </linearGradient>

          {/* Core Badge Circle: Rich Deep Teal / Forest Green */}
          <linearGradient id="brandCircleGradient" x1="12" y1="20" x2="36" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0F766E" />
            <stop offset="60%" stopColor="#0D6E5A" />
            <stop offset="100%" stopColor="#064E3B" />
          </linearGradient>
        </defs>

        {/* 1. Sprouting Leaf pointing to the upper-right (natural teardrop contour) */}
        <path
          d="M23 27C21 17 26 7 38 5C38 15 32 24 25.5 28.5C24.5 29.2 23.5 28.2 23 27Z"
          fill="url(#brandLeafGradient)"
        />

        {/* Leaf Center Spine Vein Line */}
        <path
          d="M24.5 26.5C26.5 20.5 29.5 13.5 36.5 6.5"
          stroke="#DCFCE7"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeOpacity="0.85"
        />

        {/* 2. Outer Mint Swirl / Crescent embracing the lower and left side of the circle */}
        <path
          d="M19 19C13 22 9.5 28 11 34.5C12.5 41 18.5 45.5 25.5 45C30.5 44.5 34.5 42 36.5 38.5C34.5 40 30.5 41.5 26 41C20.5 40.5 15.5 36.5 14.5 31C13.5 26 16 21.5 19 19Z"
          fill="url(#brandSwirlGradient)"
        />

        {/* 3. Core Badge Circle (Deep Teal Base) */}
        <circle
          cx="24"
          cy="33"
          r="12"
          fill="url(#brandCircleGradient)"
        />

        {/* Inner subtle rim highlight */}
        <circle
          cx="24"
          cy="33"
          r="11.5"
          stroke="#14B8A6"
          strokeWidth="0.8"
          strokeOpacity="0.3"
        />

        {/* 4. Crisp White Checkmark centered inside the core circle */}
        <path
          d="M19 33L22.5 36.5L29.5 29.5"
          stroke="#FFFFFF"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};
