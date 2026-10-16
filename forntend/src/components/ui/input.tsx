import { forwardRef, type InputHTMLAttributes } from 'react';
import { cn } from '../../lib/utils';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> { label?: string; error?: string; hint?: string }
export const Input = forwardRef<HTMLInputElement, InputProps>(({ label, error, hint, className, id, ...props }, ref) => {
  const inputId = id || props.name;
  return <label htmlFor={inputId} className="grid gap-2 text-sm font-medium">
    {label && <span>{label}</span>}
    <input ref={ref} id={inputId} aria-invalid={!!error} aria-describedby={error ? `${inputId}-error` : undefined} className={cn('h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3.5 text-[var(--text)] placeholder:text-[color-mix(in_srgb,var(--muted)_70%,transparent)] transition hover:border-[color-mix(in_srgb,var(--brand)_35%,var(--border))] focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[color-mix(in_srgb,var(--brand)_18%,transparent)]', className)} {...props} />
    {error ? <span id={`${inputId}-error`} className="text-xs text-[var(--danger)]">{error}</span> : hint ? <span className="text-xs muted">{hint}</span> : null}
  </label>;
});
Input.displayName = 'Input';
