import { useQuery } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, Clock3, Phone, PhoneCall, Video } from 'lucide-react';
import { AppSection, EmptyPanel } from '../../components/layout/app-section';
import { Button } from '../../components/ui/button';
import { initials } from '../../lib/utils';
import { toApiProblem } from '../../services/api';
import { callService } from '../../services/endpoints';
import { callController } from './call-controller';
import type { CallRecord } from '../../types/contracts';

export function CallsPage() {
  const calls = useQuery({ queryKey: ['call-history'], queryFn: callService.history, retry: 1 });
  const callAgain = (record: CallRecord, kind: 'audio'|'video') => void callController.start({ conversationId: record.conversationId, participantId: record.peerId, participantName: record.peerName, participantAvatarUrl: record.peerAvatarUrl, kind });
  return <AppSection eyebrow="Real-time" title="Calls" detail="Your private audio and video call activity, directly from Sokvia's call records." icon={PhoneCall}>
    {calls.isLoading?<div className="grid gap-3">{[1,2,3].map(item=><div key={item} className="h-20 animate-pulse rounded-2xl bg-[var(--panel)]"/>)}</div>:calls.isError?<EmptyPanel icon={Phone} title="Call history unavailable" detail={toApiProblem(calls.error).message}/>:calls.data?.items.length?<div className="grid gap-3">{calls.data.items.map(record=><article key={record.id} className="flex items-center gap-3 rounded-[22px] border border-[var(--border)] bg-[var(--panel)] p-3.5 transition hover:border-[color-mix(in_srgb,var(--brand)_30%,var(--border))] sm:p-4">
      <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-[18px] bg-[linear-gradient(145deg,var(--panel-soft),var(--violet))] font-bold">{record.peerAvatarUrl?<img src={record.peerAvatarUrl} alt="" className="size-full object-cover"/>:initials(record.peerName)}</span>
      <div className="min-w-0 flex-1"><h2 className="truncate text-sm font-bold">{record.peerName}</h2><p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs muted">{record.direction==='outgoing'?<ArrowUpRight className="size-3.5 text-[var(--brand)]"/>:<ArrowDownLeft className="size-3.5 text-[var(--violet)]"/>}<span className="capitalize">{record.direction} {record.kind}</span><span>·</span><span className={record.outcome==='ended'?'':'text-[var(--danger)]'}>{friendlyOutcome(record.outcome)}</span><span>·</span><Clock3 className="size-3"/><time>{new Date(record.startedAt).toLocaleString([],{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})}</time></p></div>
      <div className="flex gap-1"><Button variant="ghost" className="size-10 rounded-xl p-0" onClick={()=>callAgain(record,'audio')} aria-label={`Audio call ${record.peerName}`}><Phone className="size-4"/></Button><Button variant="ghost" className="size-10 rounded-xl p-0" onClick={()=>callAgain(record,'video')} aria-label={`Video call ${record.peerName}`}><Video className="size-4"/></Button></div>
    </article>)}</div>:<EmptyPanel icon={PhoneCall} title="No calls yet" detail="Start an audio or video call from any private conversation. Your completed calls will appear here."/>}
  </AppSection>;
}

function friendlyOutcome(value:string){return ({declined:'Declined',cancelled:'Cancelled',failed:'Failed',disconnected:'Disconnected',ended:'Completed',ringing:'No answer',connecting:'Interrupted'} as Record<string,string>)[value]||value}
