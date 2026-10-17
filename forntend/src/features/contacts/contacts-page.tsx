import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ContactRound, Flag, MessageCircle, Search, UserRoundSearch } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppSection, EmptyPanel } from '../../components/layout/app-section';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { initials } from '../../lib/utils';
import { toApiProblem } from '../../services/api';
import { chatService, userService } from '../../services/endpoints';
import { ReportDialog } from '../../components/shared/report-dialog';
import type { DiscoverableUser } from '../../types/contracts';

export function ContactsPage() {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [opening, setOpening] = useState('');
  const [error, setError] = useState('');
  const [reporting, setReporting] = useState<DiscoverableUser|null>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  useEffect(() => { const timer = window.setTimeout(() => setDebounced(search.trim()), 280); return () => window.clearTimeout(timer); }, [search]);
  const members = useQuery({ queryKey: ['contacts', debounced], queryFn: () => userService.search(debounced), enabled: debounced.length >= 2, retry: 1 });
  const openChat = async (memberId: string) => {
    setOpening(memberId); setError('');
    try { const conversation = await chatService.createDirect(memberId); await queryClient.invalidateQueries({ queryKey: ['conversations'] }); navigate(`/app?conversation=${encodeURIComponent(conversation.id)}`); }
    catch (reason) { setError(toApiProblem(reason).message); }
    finally { setOpening(''); }
  };
  return <AppSection eyebrow="People" title="Find your circle" detail="Discover verified Sokvia members and start a private conversation." icon={ContactRound}>
    <section className="rounded-[24px] border border-[var(--border)] bg-[var(--panel)] p-4 sm:p-5">
      <div className="relative"><Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 muted"/><Input value={search} onChange={(event)=>setSearch(event.target.value)} aria-label="Search contacts" placeholder="Search by name or username" className="h-14 rounded-2xl pl-12 text-base"/></div>
      {error&&<p role="alert" className="mt-3 rounded-xl bg-[color-mix(in_srgb,var(--danger)_12%,transparent)] p-3 text-sm text-[var(--danger)]">{error}</p>}
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {members.isLoading&&[1,2,3].map(item=><div key={item} className="h-24 animate-pulse rounded-2xl bg-[var(--panel-2)]"/>)}
        {members.isError&&<div className="sm:col-span-2 xl:col-span-3"><EmptyPanel icon={UserRoundSearch} title="Search is unavailable" detail={toApiProblem(members.error).message}/></div>}
        {members.data?.items.map(member=><article key={member.id} className="group flex items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel-2)] p-3 transition hover:-translate-y-0.5 hover:border-[color-mix(in_srgb,var(--brand)_35%,var(--border))] hover:shadow-lg">
          <span className="relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-[18px] bg-[linear-gradient(145deg,var(--brand),var(--violet))] font-bold text-slate-950">{member.avatarUrl?<img src={member.avatarUrl} alt="" className="size-full object-cover"/>:initials(member.displayName)}{member.online&&<span className="absolute bottom-0 right-0 size-3 rounded-full border-2 border-[var(--panel-2)] bg-[var(--brand)]"/>}</span>
          <div className="min-w-0 flex-1"><h2 className="truncate text-sm font-bold">{member.displayName}</h2><p className="truncate text-xs muted">@{member.username} · {member.online?'online':'offline'}</p></div>
          <Button variant="ghost" className="size-9 rounded-xl p-0" onClick={()=>setReporting(member)} aria-label={`Report ${member.displayName}`}><Flag className="size-3.5"/></Button><Button variant="ghost" className="size-10 rounded-xl p-0" loading={opening===member.id} onClick={()=>void openChat(member.id)} aria-label={`Message ${member.displayName}`}>{opening!==member.id&&<ArrowRight className="size-4"/>}</Button>
        </article>)}
      </div>
      {debounced.length<2&&<div className="mt-4"><EmptyPanel icon={MessageCircle} title="Who do you want to talk to?" detail="Type at least two characters to find someone new."/></div>}
      {members.data&&members.data.items.length===0&&<div className="mt-4"><EmptyPanel icon={UserRoundSearch} title="No one found" detail="Try a different display name or username."/></div>}
    </section>{reporting&&<ReportDialog targetType="user" targetId={reporting.id} label={reporting.displayName} onClose={()=>setReporting(null)}/>}
  </AppSection>;
}
