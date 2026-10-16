import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { LoaderCircle } from 'lucide-react';
import { cn } from '../../lib/utils';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; loading?: boolean }

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant = 'primary', loading, children, disabled, ...props }, ref) => (
  <button ref={ref} disabled={disabled || loading} className={cn(
    'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition active:scale-[.98] disabled:pointer-events-none disabled:opacity-50',
    variant === 'primary' && 'bg-[var(--brand)] text-[var(--brand-ink)] hover:brightness-105 shadow-[0_10px_30px_rgba(84,227,207,.16)]',
    variant === 'secondary' && 'surface-2 text-[var(--text)] hover:bg-[var(--panel-soft)]',
    variant === 'ghost' && 'text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]',
    variant === 'danger' && 'bg-[color-mix(in_srgb,var(--danger)_16%,transparent)] text-[var(--danger)] hover:bg-[color-mix(in_srgb,var(--danger)_22%,transparent)]', className)} {...props}>
    {loading && <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />}{children}
  </button>
));
Button.displayName = 'Button';
