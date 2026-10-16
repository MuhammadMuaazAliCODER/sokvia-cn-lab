import { useQuery } from '@tanstack/react-query';
import { MessageCircle, ShieldCheck, UsersRound } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AppSection, EmptyPanel } from '../../components/layout/app-section';
import { initials } from '../../lib/utils';
import { toApiProblem } from '../../services/api';
import { chatService } from '../../services/endpoints';

export function GroupsPage(){
  const groups=useQuery({queryKey:['conversations'],queryFn:chatService.conversations,retry:1});
  const navigate=useNavigate();
  const items=groups.data?.items.filter(item=>item.kind==='group')||[];
  return <AppSection eyebrow="Communities" title="Groups" detail="Keep projects, friends, and communities together in one shared space." icon={UsersRound} action={<span className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-xs muted"><ShieldCheck className="size-4 text-[var(--brand)]"/>Role-aware access</span>}>
    {groups.isLoading?<div className="grid gap-3 sm:grid-cols-2">{[1,2].map(item=><div key={item} className="h-28 animate-pulse rounded-2xl bg-[var(--panel)]"/>)}</div>:groups.isError?<EmptyPanel icon={UsersRound} title="Groups unavailable" detail={toApiProblem(groups.error).message}/>:items.length?<div className="grid gap-3 sm:grid-cols-2">{items.map(group=><button key={group.id} onClick={()=>navigate(`/app?conversation=${encodeURIComponent(group.id)}`)} className="flex items-center gap-4 rounded-[24px] border border-[var(--border)] bg-[var(--panel)] p-4 text-left transition hover:-translate-y-0.5 hover:border-[color-mix(in_srgb,var(--brand)_35%,var(--border))]"><span className="grid size-14 place-items-center rounded-[20px] bg-[linear-gradient(145deg,var(--violet),var(--brand))] font-bold text-slate-950">{initials(group.title)}</span><span className="min-w-0 flex-1"><strong className="block truncate">{group.title}</strong><span className="mt-1 block truncate text-xs muted">{group.lastMessage||'Start the group conversation'}</span></span><MessageCircle className="size-5 text-[var(--brand)]"/></button>)}</div>:<EmptyPanel icon={UsersRound} title="No groups yet" detail="Group creation is waiting for the backend membership contract. Existing authorized groups will appear here automatically."/>}
  </AppSection>;
}
