import { useState, useRef, useEffect } from 'react';
import { ChevronDown } from 'lucide-react';

const GST_OPTIONS: string[] = ['0'];
for (let v = 0.5; v <= 18; v += 0.5) {
  GST_OPTIONS.push(String(v));
}

export function GstComboInput({
  value,
  onChange,
  className = '',
}: {
  value: string;
  onChange: (val: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  return (
    <div ref={containerRef} className={`relative flex items-center ${className}`}>
      <input
        type="number"
        step="0.01"
        min="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-xl border border-slate-300 pl-2.5 pr-7 py-2 text-sm focus:border-indigo-500 focus:outline-none"
      />
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        tabIndex={-1}
        className="absolute right-1.5 p-1 text-slate-400 hover:text-slate-600"
        title="Select GST %"
      >
        <ChevronDown className="w-3.5 h-3.5" />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-full min-w-[90px] max-h-48 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg py-1">
          {GST_OPTIONS.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => {
                onChange(opt);
                setOpen(false);
              }}
              className={`w-full text-left px-3 py-1.5 text-xs hover:bg-indigo-50 ${
                value === opt ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-700'
              }`}
            >
              {opt}%
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
