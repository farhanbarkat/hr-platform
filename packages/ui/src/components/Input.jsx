import React from 'react';
import { cn } from '../utils/utils.js';

export const Input = React.forwardRef(({
  label,
  error,
  helperText,
  isNumeric = false,
  as = 'input', // 'input' | 'select'
  children,
  className = '',
  id,
  ...props
}, ref) => {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);
  const Component = as;

  return (
    <div className="w-full flex flex-col gap-1.5">
      {label && (
        <label htmlFor={inputId} className="text-xs font-medium text-[#171717] tracking-wide">
          {label}
        </label>
      )}

      <Component
        ref={ref}
        id={inputId}
        className={cn(
          'w-full bg-white border border-[#EBEBEB] rounded-[6px] px-4 py-2.5 text-sm text-[#171717] placeholder-[#4D4D4D] transition-all',
          'focus:outline-none focus:border-[#0070F3] focus:ring-[3px] focus:ring-[#0070F3]/15',
          'disabled:bg-[#FAFAFA] disabled:text-[#4D4D4D] disabled:cursor-not-allowed',
          isNumeric && 'font-mono text-right',
          error && 'border-[#EE0000] focus:border-[#EE0000] focus:ring-[#EE0000]/15',
          className
        )}
        {...props}
      >
        {children}
      </Component>

      {error ? (
        <p className="text-xs text-[#EE0000] font-medium mt-0.5">{error}</p>
      ) : helperText ? (
        <p className="text-xs text-[#4D4D4D] mt-0.5">{helperText}</p>
      ) : null}
    </div>
  );
});

Input.displayName = 'Input';