import React from 'react';

/**
 * @typedef {'success' | 'warning' | 'error' | 'neutral'} DeltaVariant
 */

/**
 * @param {Object} props
 * @param {string} props.label
 * @param {string|number} props.value
 * @param {string} [props.deltaText]
 * @param {DeltaVariant} [props.deltaVariant='neutral']
 * @param {string} [props.caption]
 * @param {string} [props.className]
 */
export const StatCard = ({
  label,
  value,
  deltaText,
  deltaVariant = 'neutral',
  caption,
  className = '',
}) => {
  const variantStyles = {
    success: 'bg-[#0070F3]/15 text-[#0070F3] border-[#0070F3]/30',
    warning: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
    error: 'bg-[#EE0000]/15 text-[#EE0000] border-[#EE0000]/30',
    neutral: 'bg-[#171717]/10 text-[#4D4D4D] border-[#EBEBEB]',
  };

  return (
    <div
      style={{
        clipPath: 'polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%)',
      }}
      className={`relative p-5 bg-white border border-[#EBEBEB] shadow-2xs space-y-2 select-none ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-mono tracking-wider text-[#4D4D4D] uppercase truncate">
          {label}
        </span>
      </div>

      <div className="flex items-baseline gap-3 flex-wrap">
        <span className="text-3xl font-bold font-mono text-[#171717] tracking-tight">
          {value}
        </span>

        {deltaText && (
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-medium border ${
              variantStyles[deltaVariant] || variantStyles.neutral
            }`}
          >
            {deltaText}
          </span>
        )}
      </div>

      {caption && (
        <p className="text-xs text-[#4D4D4D] font-sans pt-1 border-t border-[#FAFAFA] truncate">
          {caption}
        </p>
      )}
    </div>
  );
};