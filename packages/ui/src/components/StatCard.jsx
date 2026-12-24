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
    success: 'bg-[#1570EF]/15 text-[#1570EF] border-[#1570EF]/30',
    warning: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
    error: 'bg-[#EE0000]/15 text-[#EE0000] border-[#EE0000]/30',
    neutral: 'bg-[#101828]/10 text-[#475467] border-[#E4E7EC]',
  };

  return (
    <div
      className={`relative rounded-2xl p-5 bg-white border border-[#E4E7EC] shadow-[0_1px_2px_rgba(16,24,40,0.04)] space-y-2 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-mono tracking-wider text-[#475467] uppercase truncate">
          {label}
        </span>
      </div>

      <div className="flex items-baseline gap-3 flex-wrap">
        <span className="text-3xl font-bold font-mono text-[#101828] tracking-tight">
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
        <p className="text-xs text-[#475467] font-sans pt-1 border-t border-[#F8FAFC] truncate">
          {caption}
        </p>
      )}
    </div>
  );
};