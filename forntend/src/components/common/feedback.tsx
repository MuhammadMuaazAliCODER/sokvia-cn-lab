import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import { Button } from '../ui/button';

export function LoadingBlock({ label = 'Loading' }: { label?: string }) {
  return <div className="grid gap-3 p-5" aria-busy="true" aria-label={label}>{[1,2,3].map((n) => <div key={n} className="h-16 animate-pulse rounded-2xl bg-[var(--panel-2)]" />)}</div>;
}

export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="grid place-items-center gap-3 px-6 py-16 text-center"><span className="grid size-12 place-items-center rounded-2xl surface-2"><Inbox className="size-5 muted" /></span><div><h3 className="font-semibold">{title}</h3><p className="mt-1 max-w-sm text-sm muted">{detail}</p></div></div>;
}

export function ErrorState({ title = 'Unable to load', detail, retry }: { title?: string; detail: string; retry?: () => void }) {
  return <div className="grid place-items-center gap-3 px-6 py-14 text-center" role="alert"><span className="grid size-12 place-items-center rounded-2xl bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]"><AlertTriangle className="size-5 text-[var(--danger)]" /></span><div><h3 className="font-semibold">{title}</h3><p className="mt-1 max-w-md text-sm muted">{detail}</p></div>{retry && <Button variant="secondary" onClick={retry}><RefreshCw className="size-4" />Retry</Button>}</div>;
}
