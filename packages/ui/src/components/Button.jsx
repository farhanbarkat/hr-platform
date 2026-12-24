import React from 'react';
import { cn } from '../utils/utils.js';

export const Button = React.forwardRef(({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  disabled = false,
  className = '',
  ...props
}, ref) => {
  // Base 6px radius, min 44x44 tap target per Section A.5
  const baseStyles = 'inline-flex items-center justify-center font-sans font-medium transition-all focus:outline-none focus:ring-2 focus:ring-[#1570EF]/30 disabled:opacity-40 disabled:cursor-not-allowed rounded-[10px] min-h-[44px] min-w-[44px] select-none';

  const variants = {
    primary: 'bg-[#1570EF] text-white hover:bg-[#175CD3] active:bg-[#175CD3] border-0 shadow-[0_1px_2px_rgba(0,0,0,0.08)]',
    secondary: 'bg-transparent text-[#101828] border border-[#E4E7EC] hover:bg-black/[0.04] active:bg-black/[0.08]',
    destructive: 'bg-[#EE0000] text-white hover:bg-[#C50000] active:bg-[#C50000] border-0 shadow-[0_1px_2px_rgba(0,0,0,0.08)]',
    ghost: 'bg-transparent text-[#475467] hover:text-[#101828] hover:bg-black/[0.04] active:bg-black/[0.08] border-0',
  };

  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2 text-sm',
    lg: 'px-6 py-3 text-base',
  };

  return (
    <button
      ref={ref}
      disabled={disabled || isLoading}
      className={cn(baseStyles, variants[variant], sizes[size], className)}
      {...props}
    >
      {isLoading ? (
        <span className="inline-flex items-center gap-2">
          <svg className="animate-spin h-4 w-4 text-current" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
          </svg>
          <span>Loading...</span>
        </span>
      ) : (
        children
      )}
    </button>
  );
});

Button.displayName = 'Button';