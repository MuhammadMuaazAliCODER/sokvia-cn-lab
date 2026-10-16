import { useQuery } from '@tanstack/react-query';
import { Search, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { initials } from '../../lib/utils';
import { toApiProblem } from '../../services/api';
import { userService } from '../../services/endpoints';
import type { DiscoverableUser } from '../../types/contracts';

interface NewChatDialogProps {
  open: boolean;
  creating: boolean;
  onClose: () => void;
  onSelect: (user: DiscoverableUser) => void;
}

export function NewChatDialog({ open, creating, onClose, onSelect }: NewChatDialogProps) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !creating) onClose();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [creating, onClose, open]);

  const users = useQuery({
    queryKey: ['user-search', debounced],
    queryFn: () => userService.search(debounced),
    enabled: open && debounced.length >= 2,
    retry: 1,
  });

  if (!open) return null;
  return <div className="fixed inset-0 z-50 grid place-items-end bg-slate-950/70 p-0 backdrop-blur-sm sm:place-items-center sm:p-5" onMouseDown={(event) => { if (event.target === event.currentTarget && !creating) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="new-chat-title" className="max-h-[85dvh] w-full overflow-hidden rounded-t-3xl border border-[var(--border)] bg-[var(--panel)] shadow-2xl sm:max-w-lg sm:rounded-3xl">
      <header className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
        <div><h2 id="new-chat-title" className="text-lg font-bold">Start a new chat</h2><p className="text-xs muted">Find a verified Sokvia member</p></div>
        <Button variant="ghost" className="size-10 p-0" onClick={onClose} disabled={creating} aria-label="Close new chat"><X className="size-5"/></Button>
      </header>
      <div className="p-4 sm:p-5">
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 muted"/><Input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} className="pl-9" placeholder="Search username or display name" aria-label="Search Sokvia members"/></div>
        <div className="scrollbar-thin mt-4 min-h-48 max-h-[52dvh] overflow-y-auto" aria-live="polite">
          {query.trim().length < 2 && <Empty icon={<Search className="size-6"/>} title="Search for someone" detail="Enter at least two characters."/>}
          {query.trim().length >= 2 && users.isLoading && <div className="grid gap-2">{[1,2,3].map((item)=><div key={item} className="h-16 animate-pulse rounded-2xl bg-[var(--panel-2)]"/>)}</div>}
          {users.isError && <div className="rounded-2xl border border-[color-mix(in_srgb,var(--danger)_35%,transparent)] p-4 text-sm"><p className="font-semibold text-[var(--danger)]">Search unavailable</p><p className="mt-1 muted">{toApiProblem(users.error).message}</p><Button variant="secondary" className="mt-3" onClick={()=>void users.refetch()}>Try again</Button></div>}
          {users.data && users.data.items.length === 0 && <Empty icon={<UserRound className="size-6"/>} title="No members found" detail="Try another username or display name."/>}
          {users.data?.items.map((member)=><button key={member.id} onClick={()=>onSelect(member)} disabled={creating} className="flex w-full items-center gap-3 rounded-2xl p-3 text-left transition hover:bg-[var(--panel-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)] disabled:opacity-50">
            <span className="relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-full bg-[var(--panel-soft)] font-semibold">{member.avatarUrl?<img src={member.avatarUrl} alt="" className="size-full object-cover"/>:initials(member.displayName)}{member.online&&<span className="absolute bottom-0 right-0 size-3 rounded-full border-2 border-[var(--panel)] bg-[var(--brand)]"/>}</span>
            <span className="min-w-0 flex-1"><strong className="block truncate text-sm">{member.displayName}</strong><span className="block truncate text-xs muted">@{member.username}{member.online?' · Online':''}</span></span>
            {creating&&<span className="text-xs muted">Opening…</span>}
          </button>)}
        </div>
      </div>
    </section>
  </div>;
}

function Empty({icon,title,detail}:{icon:React.ReactNode;title:string;detail:string}) {
  return <div className="grid min-h-48 place-items-center text-center"><div><span className="mx-auto grid size-12 place-items-center rounded-2xl surface-2 muted">{icon}</span><p className="mt-3 text-sm font-semibold">{title}</p><p className="mt-1 text-xs muted">{detail}</p></div></div>;
}
