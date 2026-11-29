import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, UserPlus } from 'lucide-react';
import type { Donor } from '../shared/types.ts';

interface DonorSelectProps {
  donors: Donor[];
  value: number | null;
  onChange: (donorId: number) => void;
  onQuickAdd: (prefillName: string) => void;
  inputRef?: (el: HTMLButtonElement | null) => void;
  disabled?: boolean;
}

export function DonorSelect({
  donors,
  value,
  onChange,
  onQuickAdd,
  inputRef,
  disabled = false,
}: DonorSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const selectedDonor = useMemo(
    () => donors.find((d) => d.id === value) || null,
    [donors, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return donors;
    return donors.filter(
      (d) =>
        d.full_name.toLowerCase().includes(q) ||
        d.envelope_number.toLowerCase().includes(q),
    );
  }, [donors, query]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        ref={inputRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setQuery('');
          setOpen((prev) => !prev);
        }}
        className={`w-full h-11 px-3 text-left text-base rounded-lg border flex items-center justify-between gap-2 transition-colors focus:outline-none focus:ring-2 focus:ring-teal-600 ${
          disabled
            ? 'bg-slate-50 border-slate-200 text-slate-700 cursor-not-allowed'
            : selectedDonor
              ? 'bg-white border-slate-300 text-slate-900 font-medium'
              : 'bg-white border-slate-300 text-slate-400'
        }`}
      >
        <span className="truncate">
          {selectedDonor
            ? selectedDonor.envelope_number
              ? `${selectedDonor.full_name} (#${selectedDonor.envelope_number})`
              : selectedDonor.full_name
            : 'Select donor...'}
        </span>
        {!disabled && <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
      </button>

      {open && (
        <div className="absolute left-0 top-12 z-40 w-80 bg-white border border-slate-300 rounded-xl shadow-lg overflow-hidden">
          <div className="p-2.5 border-b border-slate-200 bg-slate-50">
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setOpen(false);
                } else if (e.key === 'Enter' && filtered.length > 0) {
                  e.preventDefault();
                  onChange(filtered[0].id);
                  setOpen(false);
                }
              }}
              placeholder="Type donor name or env #..."
              className="w-full px-3 py-2 text-base bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <div className="px-4 py-3 text-sm text-slate-500">
                No matching active donors.
              </div>
            ) : (
              filtered.map((donor) => (
                <button
                  key={donor.id}
                  type="button"
                  onClick={() => {
                    onChange(donor.id);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-4 py-2.5 text-base hover:bg-teal-50 transition-colors flex items-center justify-between gap-2 ${
                    donor.id === value ? 'bg-teal-50 text-teal-900 font-medium' : 'text-slate-800'
                  }`}
                >
                  <span className="truncate">{donor.full_name}</span>
                  {donor.envelope_number && (
                    <span className="text-sm font-mono text-slate-500 shrink-0">
                      #{donor.envelope_number}
                    </span>
                  )}
                </button>
              ))
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onQuickAdd(query.trim());
            }}
            className="w-full px-4 py-3 text-left text-base font-medium text-teal-800 bg-slate-50 hover:bg-teal-50 border-t border-slate-200 flex items-center gap-2 transition-colors"
          >
            <UserPlus className="w-4 h-4 shrink-0" />
            <span>
              {query.trim() ? `Add "${query.trim()}" as new donor` : 'Add new donor...'}
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
