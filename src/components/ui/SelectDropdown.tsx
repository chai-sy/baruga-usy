import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface SelectDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  className?: string;
  buttonClassName?: string;
  menuClassName?: string;
  disabled?: boolean;
  ariaLabel?: string;
  size?: 'xs' | 'sm';
}

export function SelectDropdown({
  value,
  onChange,
  options,
  placeholder = 'Pilih...',
  className = '',
  buttonClassName = '',
  menuClassName = '',
  disabled = false,
  ariaLabel,
  size = 'xs',
}: SelectDropdownProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const listboxId = useId();

  const selectedIndex = useMemo(
    () => options.findIndex((o) => o.value === value),
    [options, value]
  );
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  useEffect(() => {
    if (!open) return;
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);

    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open || activeIndex < 0 || !listRef.current) return;
    const item = listRef.current.children[activeIndex] as HTMLElement | undefined;
    item?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % Math.max(1, options.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? options.length - 1 : prev - 1));
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (activeIndex >= 0 && options[activeIndex]) {
        onChange(options[activeIndex].value);
        setOpen(false);
      }
    }
  };

  const sizeStyles =
    size === 'sm'
      ? 'px-3.5 py-2.5 text-sm rounded-xl'
      : 'px-3 py-2 text-xs font-medium rounded-xl';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen((v) => !v)}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center justify-between gap-2 text-left border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${sizeStyles} ${
          open
            ? 'border-[#673A94] dark:border-[#9E78D6] ring-2 ring-[#673A94]/25'
            : 'border-[#DCE0EC] dark:border-[#2C3247] hover:border-[#B6BDD4] dark:hover:border-[#3D4561]'
        } bg-[#F6F7FA] dark:bg-[#0F121D] text-[#111322] dark:text-[#F1F3FA] ${buttonClassName}`}
      >
        <span className={`truncate ${selected ? '' : 'text-[#7A819C] dark:text-[#7E86A3]'}`}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-[#69708A] dark:text-[#8F96B2] transition-transform duration-150 ${
            open ? 'rotate-180 text-[#673A94] dark:text-[#CFA6F7]' : ''
          }`}
        />
      </button>

      {open && (
        <ul
          id={listboxId}
          ref={listRef}
          role="listbox"
          className={`absolute left-0 right-0 z-50 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-[#DCE0EC] dark:border-[#2E344A] bg-white dark:bg-[#171B29] p-1 shadow-lg shadow-[#111322]/10 dark:shadow-black/45 custom-scrollbar ${menuClassName}`}
        >
          {options.length === 0 ? (
            <li className="px-3 py-2 text-xs text-[#69708A] dark:text-[#8F96B2] text-center">
              Tidak ada pilihan
            </li>
          ) : (
            options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isActive = idx === activeIndex;
              return (
                <li
                  key={`${opt.value}_${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#3E4095]/10 dark:bg-[#673A94]/28 text-[#3E4095] dark:text-[#E0CCFF] font-semibold'
                      : isActive
                      ? 'bg-[#F2F3F9] dark:bg-[#23283B] text-[#111322] dark:text-[#F1F3FA]'
                      : 'text-[#3A4057] dark:text-[#C7CCE0]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate">{opt.label}</div>
                    {opt.hint && (
                      <div className="text-[10px] text-[#69708A] dark:text-[#8F96B2] truncate font-normal">
                        {opt.hint}
                      </div>
                    )}
                  </div>
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 shrink-0 text-[#673A94] dark:text-[#CFA6F7]" />
                  )}
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
