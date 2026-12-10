import React from 'react';

// Company logo (public/image.png). The emblem art has a light background, so
// it is clipped to a circle to sit cleanly on both dark and light surfaces.
export const Logo: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <img
    src="/image.png"
    alt="NextGen Scholars"
    className={`rounded-full object-cover flex-shrink-0 ${className}`}
  />
);
