import React, { useState, useRef } from 'react';

interface TooltipProps {
  content: string;
  children: React.ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  className?: string;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  side = 'top',
  className = '',
}) => {
  const [visible, setVisible] = useState(false);
  const timeoutRef = useRef<number | null>(null);

  const handleMouseEnter = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => setVisible(true), 250);
  };

  const handleMouseLeave = () => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setVisible(false);
  };

  const sideClasses = {
    top: 'bottom-full left-1/2 -translate-x-1/2 mb-2',
    bottom: 'top-full left-1/2 -translate-x-1/2 mt-2',
    left: 'right-full top-1/2 -translate-y-1/2 mr-2',
    right: 'left-full top-1/2 -translate-y-1/2 ml-2',
  }[side];

  return (
    <div
      className={`relative inline-flex items-center justify-center ${className}`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
      onTouchEnd={() => {
        // Toggle on mobile tap for touch feedback
        setVisible((v) => !v);
      }}
    >
      {children}
      {visible && content && (
        <div
          role="tooltip"
          className={`pointer-events-none absolute z-50 whitespace-nowrap rounded-[8px] px-2.5 py-1 text-[11.5px] font-semibold tracking-wide shadow-lg transition-all duration-150 ${sideClasses}`}
          style={{
            backgroundColor: 'var(--bg-card-solid, #1E1915)',
            color: 'var(--text-primary, #FFF3DC)',
            border: '1px solid var(--border-card, #3D3025)',
            boxShadow: '0 6px 20px rgba(0,0,0,0.35)',
          }}
        >
          {content}
        </div>
      )}
    </div>
  );
};
