import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck, Phone, Trash2, UsersRound, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import { initials } from '../../lib/utils';
import { notificationService } from '../../services/endpoints';
import type { AppNotification, NotificationPreferences, WsEnvelope } from '../../types/contracts';

export function NotificationCenter() {
  const [open,setOpen]=useState(false);
  const [filter,setFilter]=useState<'all'|'unread'>('all');
  const [toast,setToast]=useState<AppNotification|null>(null);
  const panelRef=useRef<HTMLDivElement>(null);
  const navigate=useNavigate();
  const location=useLocation();
  const queryClient=useQueryClient();
  const count=useQuery({queryKey:['notifications','count'],queryFn:notificationService.unreadCount});
  const preferences=useQuery({queryKey:['notification-preferences'],queryFn:notificationService.preferences});
  const list=useInfiniteQuery({
    queryKey:['notifications',filter],
    queryFn:({pageParam})=>notificationService.list(filter==='unread',pageParam),
    initialPageParam:undefined as string|undefined,
    getNextPageParam:(page)=>page.nextCursor,
  });
  const items=useMemo(()=>list.data?.pages.flatMap(page=>page.items)||[],[list.data]);
  const refresh=()=>{void queryClient.invalidateQueries({queryKey:['notifications']});};
  const markRead=useMutation({mutationFn:notificationService.markRead,onSuccess:refresh});
  const dismiss=useMutation({mutationFn:notificationService.dismiss,onSuccess:refresh});
  const markAll=useMutation({mutationFn:notificationService.markAllRead,onSuccess:refresh});
  const clearRead=useMutation({mutationFn:notificationService.clearRead,onSuccess:refresh});

  useEffect(()=>{
    const onEvent=(raw:Event)=>{
      const event=(raw as CustomEvent<WsEnvelope>).detail;
      if(event.type==='connection.ready'||event.type.startsWith('notification.')) refresh();
      if(event.type!=='notification.created'&&event.type!=='notification.updated') return;
      const notification=event.payload as AppNotification;
      if(!notification.notificationType)return;
      if(event.type==='notification.updated'&&notification.notificationType!=='missed_call')return;
      const activeConversation=new URLSearchParams(location.search).get('conversation');
      const suppress=notification.notificationType==='incoming_call'||(notification.referenceType==='conversation'&&location.pathname==='/app'&&activeConversation===notification.referenceId);
      if(!suppress&&preferences.data?.inAppToasts!==false){
        setToast(notification);
        window.setTimeout(()=>setToast(current=>current?.id===notification.id?null:current),4500);
      }
      if(!suppress&&preferences.data?.sounds&& !inQuietHours(preferences.data)) playSound();
    };
    window.addEventListener('sokvia:event',onEvent);
    return()=>window.removeEventListener('sokvia:event',onEvent);
  },[location.pathname,location.search,preferences.data,queryClient]);
  useEffect(()=>{
    if(!open)return;
    const outside=(event:PointerEvent)=>{if(panelRef.current&&!panelRef.current.contains(event.target as Node))setOpen(false);};
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')setOpen(false);};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[open]);

  const openNotification=(notification:AppNotification)=>{
    if(!notification.readAt)markRead.mutate(notification.id);
    setOpen(false);
    if(notification.referenceType==='conversation'||notification.referenceType==='group')navigate(`/app?conversation=${notification.referenceId}`);
    else if(notification.referenceType==='call')navigate('/app/calls');
    else if(notification.referenceType==='report')navigate(notification.notificationType==='admin_report'?'/admin/reports':'/app/settings');
    else if(notification.referenceType==='feedback')navigate('/app/feedback');
  };
  const unread=count.data?.count||0;
  return <>
    <button type="button" onClick={()=>setOpen(value=>!value)} aria-label={`Notifications${unread?` (${unread} unread)`:''}`} aria-expanded={open} className="absolute right-4 top-3 z-50 grid size-10 place-items-center rounded-xl text-[var(--muted)] hover:bg-[var(--panel-2)] md:right-6 md:top-5">
      <Bell className="size-5"/>{unread>0&&<span className="absolute right-0 top-0 grid min-w-5 place-items-center rounded-full bg-[var(--danger)] px-1 text-[10px] font-bold text-white">{unread>99?'99+':unread}</span>}
    </button>
    {open&&<div ref={panelRef} role="dialog" aria-label="Notifications" className="fixed inset-x-3 bottom-[4.75rem] top-[4.75rem] z-[70] flex flex-col overflow-hidden rounded-[24px] border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow)] md:inset-auto md:right-6 md:top-16 md:h-[min(680px,calc(100dvh-5rem))] md:w-[410px]">
      <header className="flex items-center gap-2 border-b border-[var(--border)] p-4"><div className="min-w-0 flex-1"><h2 className="font-bold">Notifications</h2><p className="text-xs muted">{unread?`${unread} unread`:'You are all caught up'}</p></div><Button variant="ghost" className="size-9 p-0" onClick={()=>setOpen(false)} aria-label="Close notifications"><X className="size-4"/></Button></header>
      <div className="flex items-center gap-2 border-b border-[var(--border)] px-4 py-3"><button onClick={()=>setFilter('all')} className={`rounded-full px-3 py-1.5 text-xs ${filter==='all'?'bg-[var(--brand)] text-[var(--brand-ink)]':'bg-[var(--panel-2)]'}`}>All</button><button onClick={()=>setFilter('unread')} className={`rounded-full px-3 py-1.5 text-xs ${filter==='unread'?'bg-[var(--brand)] text-[var(--brand-ink)]':'bg-[var(--panel-2)]'}`}>Unread</button><span className="flex-1"/><button disabled={!unread} onClick={()=>markAll.mutate()} className="text-xs font-semibold text-[var(--brand)] disabled:opacity-40">Mark all read</button></div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto p-3">{list.isLoading?<div className="space-y-2">{[1,2,3].map(item=><div key={item} className="h-20 animate-pulse rounded-2xl bg-[var(--panel-2)]"/>)}</div>:list.isError?<div className="grid h-full place-items-center text-center text-sm"><div><p>Notifications are unavailable.</p><button onClick={()=>void list.refetch()} className="mt-2 font-semibold text-[var(--brand)]">Retry</button></div></div>:items.length?<div className="space-y-2">{items.map(item=><NotificationCard key={item.id} item={item} open={()=>openNotification(item)} read={()=>markRead.mutate(item.id)} dismiss={()=>dismiss.mutate(item.id)}/>) }{list.hasNextPage&&<Button variant="ghost" className="w-full" loading={list.isFetchingNextPage} onClick={()=>void list.fetchNextPage()}>Load older</Button>}</div>:<div className="grid h-full place-items-center text-center"><div><Bell className="mx-auto size-8 text-[var(--brand)]"/><p className="mt-3 font-semibold">Nothing new</p><p className="mt-1 text-xs muted">Updates will appear here.</p></div></div>}</div>
      <footer className="border-t border-[var(--border)] p-3 text-right"><button onClick={()=>clearRead.mutate()} className="text-xs muted hover:text-[var(--danger)]">Clear read notifications</button></footer>
    </div>}
    {toast&&<button onClick={()=>openNotification(toast)} className="fixed right-4 top-20 z-[80] flex max-w-sm items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-3 text-left shadow-[var(--shadow)]"><Avatar item={toast}/><span><strong className="block text-sm">{toast.title}</strong>{toast.preview&&<span className="line-clamp-1 text-xs muted">{toast.preview}</span>}</span></button>}
  </>;
}

function NotificationCard({item,open,read,dismiss}:{item:AppNotification;open:()=>void;read:()=>void;dismiss:()=>void}){return <article className={`flex gap-3 rounded-2xl border p-3 ${item.readAt?'border-transparent bg-[var(--panel-2)]':'border-[color-mix(in_srgb,var(--brand)_35%,var(--border))] bg-[color-mix(in_srgb,var(--brand)_7%,var(--panel))]'}`}><button onClick={open} aria-label={`Open notification: ${item.title}`} className="flex min-w-0 flex-1 gap-3 text-left"><Avatar item={item}/><span className="min-w-0 flex-1"><strong className="block truncate text-sm">{item.title}</strong>{item.preview&&<span className="mt-0.5 line-clamp-2 block text-xs muted">{item.preview}</span>}<span className="mt-1 block text-[10px] muted">{relativeTime(item.createdAt)}</span></span></button><span className="flex flex-col gap-1">{!item.readAt&&<button onClick={read} className="grid size-8 place-items-center rounded-lg hover:bg-[var(--panel)]" aria-label="Mark notification as read"><CheckCheck className="size-4 text-[var(--brand)]"/></button>}<button onClick={dismiss} className="grid size-8 place-items-center rounded-lg hover:bg-[var(--panel)]" aria-label="Dismiss notification"><Trash2 className="size-4 muted"/></button></span></article>}
function Avatar({item}:{item:AppNotification}){return <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-2xl bg-[var(--panel-soft)] font-bold">{item.actorAvatarUrl?<img src={item.actorAvatarUrl} alt="" className="size-full object-cover"/>:item.referenceType==='call'?<Phone className="size-5"/>:item.referenceType==='group'?<UsersRound className="size-5"/>:initials(item.actorName||'Sokvia')}</span>}
function relativeTime(value:string){const seconds=Math.max(1,Math.floor((Date.now()-new Date(value).getTime())/1000));if(seconds<60)return 'Just now';if(seconds<3600)return `${Math.floor(seconds/60)}m ago`;if(seconds<86400)return `${Math.floor(seconds/3600)}h ago`;return new Date(value).toLocaleDateString()}
function inQuietHours(preferences:NotificationPreferences){if(!preferences.quietHoursEnabled)return false;const now=new Date();const current=now.getHours()*60+now.getMinutes();const [sh,sm]=preferences.quietHoursStart.split(':').map(Number);const [eh,em]=preferences.quietHoursEnd.split(':').map(Number);const start=sh*60+sm,end=eh*60+em;return start<=end?current>=start&&current<end:current>=start||current<end}
function playSound(){try{const Context=window.AudioContext;const context=new Context();const oscillator=context.createOscillator();const gain=context.createGain();oscillator.frequency.value=620;gain.gain.setValueAtTime(.04,context.currentTime);gain.gain.exponentialRampToValueAtTime(.001,context.currentTime+.14);oscillator.connect(gain);gain.connect(context.destination);oscillator.start();oscillator.stop(context.currentTime+.14);oscillator.addEventListener('ended',()=>void context.close())}catch{return}}
