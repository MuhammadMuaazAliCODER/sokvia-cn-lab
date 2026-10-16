import { Link } from 'react-router-dom';
import { cn } from '../../lib/utils';

export function Brand({ compact = false, className }: { compact?: boolean; className?: string }) {
  return <Link to="/" className={cn('inline-flex items-center gap-3', className)} aria-label="Sokvia home">
    <img src="/sokvia-favicon.png" alt="" className="size-10 rounded-[14px] object-cover shadow-[0_10px_30px_rgba(25,113,255,.24)]" aria-hidden="true" />
    {!compact && <span className="text-xl font-bold tracking-[-.04em]">Sokvia</span>}
  </Link>;
}
