import { type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, createContext, forwardRef, useContext, useId, useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { parseMoney, toMajor } from '@/lib/money';

interface FieldIds {
  labelId?: string;
  describedBy?: string;
  invalid: boolean;
}
const FieldContext = createContext<FieldIds | null>(null);

/** ARIA wiring for controls rendered inside a <Field>: the label names them, hint/error describe them. */
function useFieldAria(rest: { id?: string; 'aria-label'?: string; 'aria-labelledby'?: string; 'aria-describedby'?: string; 'aria-invalid'?: unknown }) {
  const f = useContext(FieldContext);
  if (!f) return {};
  return {
    'aria-labelledby': rest['aria-label'] || rest['aria-labelledby'] ? rest['aria-labelledby'] : f.labelId,
    'aria-describedby': rest['aria-describedby'] ?? f.describedBy,
    'aria-invalid': (rest['aria-invalid'] as boolean | undefined) ?? (f.invalid || undefined),
  };
}

export function Field({ label, hint, error, children, className, required }: { label?: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string; required?: boolean }) {
  const id = useId();
  const labelId = label ? `${id}-label` : undefined;
  const msgId = error || hint ? `${id}-msg` : undefined;
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      {label ? (
        <span id={labelId} className="text-[12.5px] font-medium text-muted">
          {label}
          {required ? <span className="ml-0.5 text-neg" aria-hidden="true">*</span> : null}
        </span>
      ) : null}
      <FieldContext.Provider value={{ labelId, describedBy: msgId, invalid: !!error }}>{children}</FieldContext.Provider>
      {error ? (
        <span id={msgId} className="text-xs text-neg">
          {error}
        </span>
      ) : hint ? (
        <span id={msgId} className="text-xs text-faint">
          {hint}
        </span>
      ) : null}
    </div>
  );
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  const aria = useFieldAria(rest);
  return <input ref={ref} className={cn('field', className)} {...aria} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, rows = 4, ...rest }, ref) {
  const aria = useFieldAria(rest);
  return <textarea ref={ref} rows={rows} className={cn('field resize-y', className)} {...aria} {...rest} />;
});

export function Select({
  options,
  className,
  placeholder,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { options: { value: string; label: string }[]; placeholder?: string }) {
  const aria = useFieldAria(rest);
  return (
    <select className={cn('field', className)} {...aria} {...rest}>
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
  const aria = useFieldAria(rest);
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
        {...aria}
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
  const aria = useFieldAria(rest);
  return (
    <input
      {...aria}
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
  const aria = useFieldAria({});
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
        {...aria}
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
