'use client';
import { useState } from 'react';
import { Check, LayoutGrid } from 'lucide-react';
import { MENU_SIZES, type MenuSize } from '@/lib/menu-size';

// How big the categories and meal cards are, on this device only.
export function MenuSizeButton({ size, onChange }: { size: MenuSize; onChange: (size: MenuSize) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        title="Menyu ölçüsü"
        aria-label="Menyu ölçüsü"
        aria-expanded={open}
        className="w-10 h-10 flex items-center justify-center rounded-xl border border-stone-200 text-stone-600 hover:bg-stone-50 active:scale-95"
      >
        <LayoutGrid className="w-4 h-4" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full mt-1.5 z-20 w-44 bg-white border border-stone-200 rounded-xl shadow-lg p-1.5">
            <p className="px-2.5 pt-1 pb-1.5 text-xs font-semibold text-stone-500">Menyu ölçüsü</p>
            {MENU_SIZES.map(s => (
              <button
                key={s.id}
                type="button"
                aria-pressed={s.id === size}
                onClick={() => { onChange(s.id); setOpen(false); }}
                className={`w-full flex items-center justify-between h-10 px-2.5 rounded-lg text-sm font-medium ${s.id === size ? 'bg-primary-50 text-primary-800' : 'text-stone-700 hover:bg-stone-50'}`}
              >
                {s.label}
                {s.id === size && <Check className="w-4 h-4" />}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
