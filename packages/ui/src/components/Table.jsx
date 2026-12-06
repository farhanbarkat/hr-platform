import React from 'react';
import { cn } from '../utils/utils.js';

export const Table = ({ children, className = '', ...props }) => (
  <div className="w-full overflow-x-auto border border-[#EBEBEB] rounded-[8px] bg-white">
    <table className={cn('w-full border-collapse text-left text-sm', className)} {...props}>
      {children}
    </table>
  </div>
);

export const TableHead = ({ children, className = '', ...props }) => (
  <thead className={cn('bg-[#FAFAFA] border-b border-[#EBEBEB] text-xs font-semibold text-[#4D4D4D] uppercase tracking-wider', className)} {...props}>
    {children}
  </thead>
);

export const TableBody = ({ children, className = '', ...props }) => (
  <tbody className={cn('divide-y divide-[#EBEBEB] text-[#171717]', className)} {...props}>
    {children}
  </tbody>
);

export const TableRow = ({ children, className = '', ...props }) => (
  <tr className={cn('hover:bg-[#FAFAFA]/60 transition-colors', className)} {...props}>
    {children}
  </tr>
);

export const TableCell = ({
  children,
  isMono = false,
  isRight = false,
  className = '',
  ...props
}) => (
  <td
    className={cn(
      'px-4 py-3 text-sm align-middle',
      isMono && 'font-mono text-[13px]',
      isRight && 'text-right',
      className
    )}
    {...props}
  >
    {children}
  </td>
);