import React from 'react';
import { cn } from '../utils/utils.js';

export const Badge = ({
  children,
  variant = 'info',
  className = '',
}) => {
  const variants = {
    success: 'bg-[#0070F3]/15 text-[#0070F3] border-[#0070F3]/30',
    warning: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
    error: 'bg-[#EE0000]/15 text-[#EE0000] border-[#EE0000]/30',
    info: 'bg-[#0070F3]/15 text-[#0070F3] border-[#0070F3]/30',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border font-sans tracking-wide uppercase',
        variants[variant],
        className
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
};