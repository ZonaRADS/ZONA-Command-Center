import { type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, forwardRef, useId, useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { parseMoney, toMajor } from '@/lib/money';

export function Field({ label, hint, error, children, className, required }: { label?: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string; required?: boolean }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      {label ? (
        <span className="text-[12.5px] font-medium text-muted">
          {label}
          {required ? <span className="ml-0.5 text-neg">*</span> : null}
        </span>
      ) : null}
      {children}
      {error ? <span className="text-xs text-neg">{error}</span> : hint ? <span className="text-xs text-faint">{hint}</span> : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cn('field', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, rows = 4, ...rest }, ref) {
  return <textarea ref={ref} rows={rows} className={cn('field resize-y', className)} {...rest} />;
});

export function Select({
  options,
  className,
  placeholder,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[]; placeholder?: string }) {
  return (
    <select className={cn('field', className)} {...rest}>
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Currency input that edits a value in minor units. Keeps the raw text while typing. */
export function MoneyInput({
  value,
  onChange,
  className,
  allowNegative,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: number | null | undefined; onChange: (v: number | null) => void; allowNegative?: boolean }) {
  const [text, setText] = useState(value === null || value === undefined ? '' : toMajor(value).toFixed(2));
  const [focused, setFocused] = useState(false);
  const display = focused ? text : value === null || value === undefined ? '' : toMajor(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <div className={cn('relative', className)}>
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-faint">$</span>
      <input
        inputMode="decimal"
        className="field num pl-6"
        value={display}
        onFocus={() => {
          setFocused(true);
          setText(value === null || value === undefined ? '' : toMajor(value).toFixed(2));
        }}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          setText(e.target.value);
          const parsed = parseMoney(e.target.value);
          onChange(parsed === null ? null : allowNegative ? parsed : Math.abs(parsed));
        }}
        {...rest}
      />
    </div>
  );
}

export function NumberInput({
  value,
  onChange,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: number | null | undefined; onChange: (v: number | null) => void }) {
  return (
    <input
      type="number"
      inputMode="decimal"
      className={cn('field num', className)}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      {...rest}
    />
  );
}

export function TagsInput({ value, onChange, placeholder = 'Add tag…', suggestions = [] }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: string[] }) {
  const [text, setText] = useState('');
  const id = useId();
  const add = (t: string) => {
    const tag = t.trim().replace(/,$/, '').slice(0, 40);
    if (tag && !value.includes(tag)) onChange([...value, tag]);
    setText('');
  };
  return (
    <div className="field flex h-auto min-h-9 flex-wrap items-center gap-1.5 py-1.5">
      {value.map((t) => (
        <span key={t} className="inline-flex h-6 items-center gap-1 rounded-full bg-raised pl-2 pr-1 text-xs text-fg ring-1 ring-line">
          {t}
          <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} className="rounded-full p-0.5 text-faint hover:text-fg">
            <X size={11} />
          </button>
        </span>
      ))}
      <input
        list={suggestions.length ? id : undefined}
        className="min-w-[80px] flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-faint"
        value={text}
        placeholder={value.length ? '' : placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add(text);
          } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => text && add(text)}
      />
      {suggestions.length ? (
        <datalist id={id}>
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      ) : null}
    </div>
  );
}

export function FormGrid({ children, cols = 2 }: { children: ReactNode; cols?: 1 | 2 | 3 }) {
  return <div className={cn('grid gap-4', cols === 2 && 'sm:grid-cols-2', cols === 3 && 'sm:grid-cols-3')}>{children}</div>;
}

export function Rating({ value, onChange, max = 5 }: { value: number; onChange: (v: number) => void; max?: number }) {
  return (
    <div className="flex gap-1" role="radiogroup">
      {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} of ${max}`}
          onClick={() => onChange(value === n ? 0 : n)}
          className={cn('h-8 w-8 rounded-md text-[13px] font-semibold ring-1 ring-inset transition-colors', n <= value ? 'bg-accent-soft text-accent ring-transparent' : 'text-faint ring-line hover:text-fg')}
        >
          {n}
        </button>
      ))}
    </div>
  );
}
