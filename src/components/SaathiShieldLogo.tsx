import React from 'react';

interface SaathiShieldLogoProps {
  size?: number;
  className?: string;
}

/**
 * Calm botanical-sage shield emblem representing SAATHI protection & women safety.
 */
export const SaathiShieldLogo: React.FC<SaathiShieldLogoProps> = ({ size = 28, className }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M18 3L5.5 7.8V16.8C5.5 24.9 10.8 31.3 18 33.5C25.2 31.3 30.5 24.9 30.5 16.8V7.8L18 3Z"
        fill="#588157"
      />
      <circle cx="18" cy="14.2" r="4.2" stroke="#FFFFFF" strokeWidth="2.1" />
      <path
        d="M18 18.4V25.2M15.2 22.3H20.8"
        stroke="#FFFFFF"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
    </svg>
  );
};
