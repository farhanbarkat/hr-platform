import React from 'react';

/**
 * @typedef {'text' | 'mono' | 'actor' | 'badge' | 'action'} ColumnType
 *
 * @typedef {Object} ColumnDef
 * @property {string} key
 * @property {string} label
 * @property {ColumnType} [type='text']
 * @property {'left' | 'center' | 'right'} [align='left']
 * @property {(value: any, row: any) => React.ReactNode} [render]
 * @property {string} [actionLabel]
 * @property {(row: any) => void} [onAction]
 */

export const DataTable = ({
  columns = [],
  data = [],
  badgeColorMap = {},
  emptyMessage = 'No records found.',
  isLoading = false,
  className = '',
}) => {
  const defaultBadgeStyles = {
    green: 'bg-[#0070F3]/15 text-[#0070F3] border-[#0070F3]/30',
    blue: 'bg-[#0070F3]/15 text-[#0070F3] border-[#0070F3]/30',
    amber: 'bg-[#F5A623]/15 text-[#F5A623] border-[#F5A623]/30',
    red: 'bg-[#EE0000]/15 text-[#EE0000] border-[#EE0000]/30',
    neutral: 'bg-[#171717]/10 text-[#4D4D4D] border-[#EBEBEB]',
  };

  const renderCellContent = (col, row) => {
    const rawVal = row[col.key];

    if (col.render) {
      return col.render(rawVal, row);
    }

    switch (col.type) {
      case 'mono':
        return (
          <span className="font-mono text-xs text-[#171717]">
            {rawVal ? `[${rawVal}]` : '—'}
          </span>
        );

      case 'actor': {
        const name = row.actorName || row.name || rawVal || 'Unknown';
        const email = row.actorEmail || row.email || '';
        const initials = row.actorInitials || name.slice(0, 2).toUpperCase();

        return (
          <div className="flex items-center gap-2.5">
            {row.actorAvatar ? (
              <img
                src={row.actorAvatar}
                alt={name}
                className="w-7 h-7 rounded-full object-cover border border-[#EBEBEB]"
              />
            ) : (
              <div className="w-7 h-7 rounded-full bg-[#171717] text-[#FAFAFA] font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#171717] truncate leading-tight">
                {name}
              </p>
              {email && (
                <p className="text-[11px] font-mono text-[#4D4D4D] truncate">
                  {email}
                </p>
              )}
            </div>
          </div>
        );
      }

      case 'badge': {
        const badgeColorKey = badgeColorMap[rawVal] || 'neutral';
        const styleClass = defaultBadgeStyles[badgeColorKey] || defaultBadgeStyles.neutral;

        return (
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-[4px] text-[10px] font-mono font-semibold tracking-wide uppercase border ${styleClass}`}
          >
            {rawVal}
          </span>
        );
      }

      case 'action':
        return (
          <button
            type="button"
            onClick={() => col.onAction && col.onAction(row)}
            className="text-xs font-semibold text-[#0070F3] hover:text-[#0761D1] hover:underline cursor-pointer transition-colors"
          >
            {col.actionLabel || 'View'}
          </button>
        );

      case 'text':
      default:
        return <span className="text-xs text-[#171717]">{rawVal ?? '—'}</span>;
    }
  };

  return (
    <div className={`w-full overflow-hidden border border-[#EBEBEB] rounded-[8px] bg-white shadow-2xs ${className}`}>
      <div className="w-full overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[640px]">
          <thead>
            <tr className="border-b border-[#EBEBEB] bg-[#FAFAFA]/80">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`px-4 py-3 text-[10px] font-mono font-bold tracking-wider uppercase text-[#4D4D4D] ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                        ? 'text-center'
                        : 'text-left'
                  }`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EBEBEB]">
            {isLoading ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-10 text-center text-xs font-mono text-[#4D4D4D]">
                  Loading records...
                </td>
              </tr>
            ) : data.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-8 text-center text-xs text-[#4D4D4D]">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              data.map((row, idx) => (
                <tr key={row.id || row._id || idx} className="hover:bg-[#FAFAFA]/50 transition-colors">
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-3.5 align-middle ${
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      }`}
                    >
                      {renderCellContent(col, row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};