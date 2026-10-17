import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Volume2 } from 'lucide-react';
import { notificationService } from '../../services/endpoints';
import type { NotificationPreferences } from '../../types/contracts';

const options:Array<{key:keyof NotificationPreferences;label:string;detail:string}>=[
  {key:'inAppToasts',label:'In-app toasts',detail:'Show a compact alert while using Sokvia.'},
  {key:'privateMessages',label:'Private messages',detail:'Store alerts for new direct messages.'},
  {key:'groupMessages',label:'Group messages',detail:'Store alerts for new group messages.'},
  {key:'callAlerts',label:'Call alerts',detail:'Keep incoming and missed calls in notification history.'},
  {key:'groupActivity',label:'Group activity',detail:'Membership, role and important group updates.'},
  {key:'sounds',label:'Notification sound',detail:'Play one subtle sound for a new alert.'},
  {key:'showPreviews',label:'Message previews',detail:'Include a short authorized preview in alerts.'},
];

export function NotificationPreferencesPanel(){
  const client=useQueryClient();
  const query=useQuery({queryKey:['notification-preferences'],queryFn:notificationService.preferences});
  const mutation=useMutation({mutationFn:notificationService.updatePreferences,onSuccess:(value)=>client.setQueryData(['notification-preferences'],value)});
  const update=(patch:Partial<NotificationPreferences>)=>{if(query.data)mutation.mutate({...query.data,...patch})};
  if(query.isLoading)return <div className="h-56 animate-pulse rounded-[24px] bg-[var(--panel)]"/>;
  if(query.isError||!query.data)return <section className="rounded-[24px] border border-[var(--border)] bg-[var(--panel)] p-5 text-sm">Notification preferences are unavailable. <button onClick={()=>void query.refetch()} className="font-semibold text-[var(--brand)]">Retry</button></section>;
  return <section className="rounded-[24px] border border-[var(--border)] bg-[var(--panel)] p-5 lg:col-span-2">
    <div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-2xl bg-[var(--panel-2)] text-[var(--brand)]"><Bell className="size-5"/></span><div><h2 className="font-bold">Notifications</h2><p className="text-xs muted">Choose which optional alerts Sokvia stores and presents.</p></div></div>
    <div className="mt-5 grid gap-3 sm:grid-cols-2">{options.map(option=><label key={option.key} className="flex cursor-pointer items-center gap-3 rounded-2xl bg-[var(--panel-2)] p-3"><span className="min-w-0 flex-1"><strong className="block text-sm">{option.label}</strong><span className="text-xs muted">{option.detail}</span></span><input type="checkbox" checked={Boolean(query.data[option.key])} disabled={mutation.isPending} onChange={event=>update({[option.key]:event.target.checked})} className="size-5 accent-[var(--brand)]"/></label>)}</div>
    <div className="mt-3 rounded-2xl bg-[var(--panel-2)] p-3"><label className="flex items-center gap-3"><Volume2 className="size-5 text-[var(--brand)]"/><span className="min-w-0 flex-1"><strong className="block text-sm">Quiet hours</strong><span className="text-xs muted">Mute notification sounds during this time.</span></span><input type="checkbox" checked={query.data.quietHoursEnabled} onChange={event=>update({quietHoursEnabled:event.target.checked})} className="size-5 accent-[var(--brand)]"/></label>{query.data.quietHoursEnabled&&<div className="mt-3 flex items-center gap-2 pl-8 text-xs"><input aria-label="Quiet hours start" type="time" value={query.data.quietHoursStart} onChange={event=>update({quietHoursStart:event.target.value})} className="rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2"/><span>to</span><input aria-label="Quiet hours end" type="time" value={query.data.quietHoursEnd} onChange={event=>update({quietHoursEnd:event.target.value})} className="rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2"/></div>}</div>
    {mutation.isError&&<p role="alert" className="mt-3 text-xs text-[var(--danger)]">Your notification preferences could not be saved.</p>}
  </section>;
}
