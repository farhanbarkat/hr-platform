import { Children, isValidElement, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const textFromNode = (node) => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textFromNode).join('');
  if (isValidElement(node)) return textFromNode(node.props?.children);
  return '';
};

const collectOptions = (children, bucket = []) => {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === 'option') {
      bucket.push({
        value: child.props.value ?? textFromNode(child.props.children),
        label: textFromNode(child.props.children) || String(child.props.value ?? ''),
        disabled: Boolean(child.props.disabled),
      });
      return;
    }
    if (child.props?.children) collectOptions(child.props.children, bucket);
  });
  return bucket;
};

export default function SearchableSelect({
  children,
  value = '',
  onChange,
  className = '',
  disabled = false,
  required = false,
  name,
  id,
  placeholder,
  searchPlaceholder = 'Type to search...',
}) {
  const generatedId = useId();
  const controlId = id || generatedId;
  const rootRef = useRef(null);
  const menuRef = useRef(null);
  const searchRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuStyle, setMenuStyle] = useState(null);

  const options = useMemo(() => collectOptions(children), [children]);
  const selected = options.find((option) => String(option.value) === String(value ?? ''));
  const emptyOption = options.find((option) => String(option.value) === '');
  const filtered = options.filter((option) => {
    const haystack = `${option.label} ${option.value}`.toLowerCase();
    return haystack.includes(query.trim().toLowerCase());
  });

  const emit = (nextValue) => {
    onChange?.({ target: { value: nextValue, name } });
  };

  const updateMenuPosition = () => {
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect) return;
    const maxHeight = 280;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 180 && rect.top > spaceBelow;
    setMenuStyle({
      position: 'fixed',
      left: rect.left,
      width: Math.max(rect.width, 180),
      zIndex: 90,
      ...(openUp
        ? { bottom: window.innerHeight - rect.top + 4, maxHeight }
        : { top: rect.bottom + 4, maxHeight }),
    });
  };

  useEffect(() => {
    if (!open) return undefined;
    updateMenuPosition();
    const onPointer = (event) => {
      if (rootRef.current?.contains(event.target) || menuRef.current?.contains(event.target)) return;
      setQuery('');
      setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === 'Escape') {
        setQuery('');
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointer);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);
    const focusTimer = window.setTimeout(() => searchRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('mousedown', onPointer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${className}`.trim()}>
      {required ? (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value ?? ''}
          onChange={() => {}}
          className="pointer-events-none absolute h-0 w-0 opacity-0"
        />
      ) : null}
      <button
        id={controlId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          setOpen((current) => {
            if (current) setQuery('');
            return !current;
          });
        }}
        className={`flex w-full items-center justify-between gap-2 rounded border border-[#E4E7EC] bg-white px-3 py-2 text-left text-xs text-[#101828] disabled:cursor-not-allowed disabled:opacity-60 ${className}`.trim()}
      >
        <span className={`truncate ${selected && String(selected.value) !== '' ? '' : 'text-[#667085]'}`}>
          {selected?.label || placeholder || emptyOption?.label || 'Select...'}
        </span>
        <span className="font-mono text-[10px] text-[#475467]">{open ? '▲' : '▼'}</span>
      </button>

      {open && menuStyle && createPortal(
        <div
          ref={menuRef}
          style={menuStyle}
          className="overflow-hidden rounded-lg border border-[#E4E7EC] bg-white shadow-xl"
        >
          <div className="border-b border-[#E4E7EC] p-2">
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={searchPlaceholder}
              className="w-full rounded border border-[#E4E7EC] px-2 py-1.5 text-xs outline-none focus:border-[#1570EF]"
            />
          </div>
          <ul role="listbox" className="max-h-56 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-3 py-2 text-xs text-[#667085]">No matches</li>
            ) : filtered.map((option) => {
              const active = String(option.value) === String(value ?? '');
              return (
                <li key={`${option.value}-${option.label}`}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    disabled={option.disabled}
                    onClick={() => {
                      if (option.disabled) return;
                      emit(option.value);
                      setQuery('');
                      setOpen(false);
                    }}
                    className={`block w-full px-3 py-2 text-left text-xs ${
                      active ? 'bg-[#EFF4FF] font-semibold text-[#1570EF]' : 'text-[#101828] hover:bg-[#F8FAFC]'
                    } disabled:opacity-50`}
                  >
                    {option.label}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>,
        document.body
      )}
    </div>
  );
}
