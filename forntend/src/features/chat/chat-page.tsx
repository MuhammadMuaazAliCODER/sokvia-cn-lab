import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, Check, CheckCheck, GalleryHorizontal, MessageCircleMore, Mic, MoreHorizontal, Paperclip, Phone, Plus, RotateCcw, Search, Send, Smile, Video, WifiOff } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ErrorState, LoadingBlock } from '../../components/common/feedback';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { cn, initials } from '../../lib/utils';
import { toApiProblem } from '../../services/api';
import { chatService } from '../../services/endpoints';
import { websocketManager } from '../../services/websocket-manager';
import { useAuthStore } from '../../stores/auth-store';
import { useChatStore } from '../../stores/chat-store';
import type { Conversation, CursorPage, DiscoverableUser, Message, WsEnvelope } from '../../types/contracts';
import { NewChatDialog } from './new-chat-dialog';
import { MediaQueue, type PendingMedia, validateFiles, VoiceNoteComposer } from '../media/media-composer';
import { MediaGallery, MediaMessage } from '../media/media-message';
import { callController } from '../calls/call-controller';
import { GroupDetails } from '../groups/group-details';

const EMPTY_MESSAGES: Message[] = [];
const EMPTY_USER_IDS: string[] = [];

export function ChatPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [selected, setSelected] = useState<string | null>(() => searchParams.get('conversation'));
  const [search, setSearch] = useState('');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['conversations'], queryFn: chatService.conversations, retry: 1 });
  const presence = useChatStore((state) => state.presence);
  const connectionStatus = useChatStore((state) => state.connectionStatus);
  const currentUserId = useAuthStore((state) => state.user?.id);
  const filtered = useMemo(() => query.data?.items.filter((conversation) => conversation.title.toLowerCase().includes(search.toLowerCase())) || [], [query.data, search]);
  const active = query.data?.items.find((conversation) => conversation.id === selected);

  useEffect(() => {
    const requested = searchParams.get('conversation');
    if (requested) setSelected(requested);
  }, [searchParams]);

  useEffect(() => {
    const onEvent = (raw: Event) => {
      const event = (raw as CustomEvent<WsEnvelope>).detail;
      if (event.type === 'conversation.created' || event.type === 'connection.ready') {
        void queryClient.invalidateQueries({ queryKey: ['conversations'] });
      }
      if (event.type.startsWith('group.')) {
        const payload = event.payload as { groupId?: string; userId?: string };
        void queryClient.invalidateQueries({ queryKey: ['conversations'] });
        if (payload.groupId) void queryClient.invalidateQueries({ queryKey: ['group', payload.groupId] });
        if (payload.groupId === selected && (event.type === 'group.deleted' || ((event.type === 'group.member_removed' || event.type === 'group.member_left') && payload.userId === currentUserId))) setSelected(null);
      }
      if (event.type === 'connection.ready') {
        void queryClient.invalidateQueries({ queryKey: ['messages'] });
      } else if (event.type === 'message.created' || event.type === 'message.accepted' || event.type === 'file.complete') {
        const message = event.type === 'file.complete' ? (event.payload as { message: Message }).message : event.payload as Message;
        queryClient.setQueryData<CursorPage<Conversation>>(['conversations'], (current) => {
          if (!current) return current;
          const index = current.items.findIndex((item) => item.id === message.conversationId);
          if (index < 0) return current;
          const existing = current.items[index];
          const isIncoming = message.senderId !== currentUserId;
          const updated = {
            ...existing,
            lastMessage: message.body,
            lastMessageAt: message.createdAt,
            unreadCount: isIncoming && selected !== message.conversationId ? existing.unreadCount + 1 : existing.unreadCount,
          };
          return { ...current, items: [updated, ...current.items.filter((_, itemIndex) => itemIndex !== index)] };
        });
      } else if (event.type === 'presence.changed') {
        const payload = event.payload as { userId: string; online: boolean };
        queryClient.setQueryData<CursorPage<Conversation>>(['conversations'], (current) => current ? ({
          ...current,
          items: current.items.map((item) => item.participantId === payload.userId ? { ...item, online: payload.online } : item),
        }) : current);
      }
    };
    window.addEventListener('sokvia:event', onEvent);
    return () => window.removeEventListener('sokvia:event', onEvent);
  }, [currentUserId, queryClient, selected]);

  const startChat = async (member: DiscoverableUser) => {
    setCreating(true);
    setCreateError('');
    try {
      const conversation = await chatService.createDirect(member.id);
      queryClient.setQueryData<CursorPage<Conversation>>(['conversations'], (current) => {
        if (!current) return { items: [conversation] };
        if (current.items.some((item) => item.id === conversation.id)) return current;
        return { ...current, items: [conversation, ...current.items] };
      });
      setSelected(conversation.id);
      setSearchParams({ conversation: conversation.id }, { replace: true });
      setNewChatOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['conversations'] });
    } catch (error) {
      setCreateError(toApiProblem(error).message);
    } finally {
      setCreating(false);
    }
  };

  return <main className="grid h-[calc(100dvh-8rem)] min-h-0 min-w-0 grid-rows-[minmax(0,1fr)] overflow-hidden md:h-full md:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]">
    <section className={cn('min-w-0 border-r border-[var(--border)] bg-[var(--panel)]', selected && 'hidden md:block')}>
      <div className="flex h-[88px] items-center justify-between px-5"><div><p className="text-[11px] font-bold uppercase tracking-[.18em] text-[var(--brand)]">Inbox</p><h1 className="mt-1 text-2xl font-bold tracking-[-.04em]">Messages</h1></div><Button className="size-11 rounded-2xl p-0" aria-label="Start a new chat" onClick={() => setNewChatOpen(true)}><Plus className="size-5"/></Button></div>
      <div className="px-4"><div className="relative"><Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 muted"/><Input aria-label="Search conversations" placeholder="Search conversations" value={search} onChange={(event) => setSearch(event.target.value)} className="h-12 rounded-2xl border-transparent bg-[var(--panel-2)] pl-10"/></div></div>
      <div className="flex items-center justify-between px-5 pb-2 pt-5"><span className="text-xs font-semibold">Recent chats</span><span className="text-[11px] muted">{filtered.length} {filtered.length === 1 ? 'chat' : 'chats'}</span></div>
      <div className="scrollbar-thin h-[calc(100%-12.25rem)] overflow-y-auto px-2">{query.isLoading?<LoadingBlock/>:query.isError?<ErrorState detail={toApiProblem(query.error).message} retry={()=>void query.refetch()}/>:filtered.length?<div className="space-y-1">{filtered.map((conversation)=><ConversationRow key={conversation.id} conversation={conversation} online={conversation.participantId ? (presence[conversation.participantId]?.online ?? conversation.online) : conversation.online} active={selected===conversation.id} onClick={()=>{setSelected(conversation.id);setSearchParams({conversation:conversation.id},{replace:true});}}/>)}</div>:<div className="px-5 py-14 text-center text-sm muted"><span className="mx-auto grid size-12 place-items-center rounded-2xl bg-[var(--panel-2)]"><MessageCircleMore className="size-5"/></span><p className="mt-4">No conversations yet.</p><Button className="mt-4" onClick={()=>setNewChatOpen(true)}>Start your first chat</Button></div>}</div>
    </section>
    <section className={cn('min-w-0 bg-[var(--bg)]', !selected && 'hidden md:block')}>{active?<ConversationPanel conversation={{...active, online: active.participantId ? (presence[active.participantId]?.online ?? active.online) : active.online}} back={()=>{setSelected(null);setSearchParams({}, {replace:true});}}/>:<div className="grid h-full place-items-center p-6 text-center"><div><span className="mx-auto grid size-16 place-items-center rounded-3xl bg-[color-mix(in_srgb,var(--brand)_12%,transparent)]"><Send className="size-7 text-[var(--brand)]"/></span><h2 className="mt-6 text-2xl font-bold">Your space to connect</h2><p className="mt-2 max-w-sm text-sm muted">Choose a conversation or start a new one.</p><Button className="mt-5" onClick={()=>setNewChatOpen(true)}><Plus className="size-4"/>New chat</Button></div></div>}</section>
    <NewChatDialog open={newChatOpen} creating={creating} onClose={()=>{setNewChatOpen(false);setCreateError('');}} onSelect={(member)=>void startChat(member)}/>
    {createError&&<div role="alert" className="fixed bottom-20 left-1/2 z-[60] -translate-x-1/2 rounded-xl bg-[var(--danger)] px-4 py-3 text-sm font-semibold text-white shadow-xl">{createError}</div>}
    {connectionStatus!=='connected'&&<div role="status" className="fixed right-4 top-4 z-40 flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--panel)] px-4 py-3 text-xs font-semibold shadow-xl"><WifiOff className="size-4 text-amber-400"/>{connectionStatus==='offline'?'You are offline. Drafts are safe.':connectionStatus==='reconnecting'?'Reconnecting to Sokvia…':connectionStatus==='error'?'Real-time connection unavailable':'Connecting to Sokvia…'}</div>}
  </main>;
}

function ConversationRow({ conversation, online, active, onClick }: { conversation: Conversation; online?: boolean; active: boolean; onClick: () => void }) {
  return <button onClick={onClick} aria-label={`Open conversation ${conversation.title}`} className={cn('group relative flex w-full items-center gap-3 rounded-2xl px-3 py-3.5 text-left transition hover:bg-[var(--panel-2)]',active&&'bg-[var(--panel-2)] shadow-[inset_3px_0_0_var(--brand)]')}><span className="relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-[18px] bg-[linear-gradient(145deg,var(--panel-soft),var(--panel-2))] font-bold text-[var(--text)] ring-1 ring-inset ring-white/5">{conversation.avatarUrl?<img src={conversation.avatarUrl} alt="" className="size-full object-cover"/>:initials(conversation.title)}<span className={cn('absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full border-[3px] border-[var(--panel)]',online?'bg-[var(--brand)]':'bg-[var(--muted)]')}/></span><span className="min-w-0 flex-1"><span className="flex items-start justify-between gap-2"><strong className="truncate text-[13px]">{conversation.title}</strong><span className="shrink-0 text-right"><span className="block text-[10px] muted">{conversation.lastMessageAt?new Date(conversation.lastMessageAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):''}</span><span className={cn('mt-0.5 block text-[9px] font-semibold',online?'text-[var(--brand)]':'muted')}>{online?'Online':'Offline'}</span></span></span><span className="mt-1 flex items-center justify-between gap-2"><span className="truncate text-xs muted">{conversation.lastMessage||'Start the conversation'}</span>{conversation.unreadCount>0&&<span className="grid min-w-5 place-items-center rounded-full bg-[var(--brand)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--brand-ink)]">{conversation.unreadCount}</span>}</span></span></button>;
}

function ConversationPanel({ conversation, back }: { conversation: Conversation; back: () => void }) {
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user)!;
  const draft = useChatStore((state) => state.drafts[conversation.id] || '');
  const setDraft = useChatStore((state) => state.setDraft);
  const live = useChatStore((state) => state.liveMessages[conversation.id] || EMPTY_MESSAGES);
  const addLive = useChatStore((state) => state.addLiveMessage);
  const updateStatus = useChatStore((state) => state.updateMessageStatus);
  const typing = useChatStore((state) => state.typing[conversation.id] || EMPTY_USER_IDS);
  const connectionStatus = useChatStore((state) => state.connectionStatus);
  const [sendError, setSendError] = useState('');
  const [pendingMedia, setPendingMedia] = useState<PendingMedia[]>([]);
  const [mediaError, setMediaError] = useState('');
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [groupDetailsOpen, setGroupDetailsOpen] = useState(false);
  const [olderMessages, setOlderMessages] = useState<Message[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null>(null);
  const [olderRequested, setOlderRequested] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState('');
  const messages = useQuery({ queryKey: ['messages', conversation.id], queryFn: () => chatService.messages(conversation.id), retry: 1 });
  const bottomRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const preserveScrollRef = useRef(false);
  const typingTimer = useRef<number | undefined>(undefined);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const all = useMemo(() => {
    const merged = [...olderMessages, ...(messages.data?.items || []), ...live];
    const unique = new Map<string, Message>();
    for (const message of merged) {
      const key = message.clientId || message.id;
      unique.set(key, { ...unique.get(key), ...message });
    }
    return [...unique.values()].sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime());
  }, [live, messages.data, olderMessages]);

  useEffect(() => {
    setOlderMessages([]);
    setOlderCursor(null);
    setOlderRequested(false);
    setOlderError('');
  }, [conversation.id]);
  useEffect(() => {
    let active = true;
    void chatService.markRead(conversation.id).then(() => {
      if (!active) return;
      queryClient.setQueryData<CursorPage<Conversation>>(['conversations'], (current) => current ? ({
        ...current,
        items: current.items.map((item) => item.id === conversation.id ? { ...item, unreadCount: 0 } : item),
      }) : current);
    }).catch(() => {
      // Keep the badge when persistence fails; a later open/reconnect can retry.
    });
    return () => { active = false; };
  }, [conversation.id, queryClient]);
  useEffect(() => {
    if (preserveScrollRef.current) return;
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [all.length]);
  useEffect(() => {
    for (const message of all) {
      if (message.senderId !== user.id && !message.id.startsWith('local-')) websocketManager.sendReceipt('message.read', message.id);
    }
  }, [all, user.id]);

  const send = async (body: string, existingClientId?: string) => {
    if (!body.trim()) return;
    const clientId = existingClientId || crypto.randomUUID();
    const optimistic: Message = { id: `local-${clientId}`, conversationId: conversation.id, senderId: user.id, clientId, body: body.trim(), createdAt: new Date().toISOString(), status: 'sending' };
    addLive(optimistic);
    setSendError('');
    try {
      const accepted = await websocketManager.sendMessage(conversation.id, optimistic.body, clientId);
      updateStatus(conversation.id, clientId, 'sent', accepted);
      if (!existingClientId) setDraft(conversation.id, '');
      websocketManager.send('typing.stop', { conversationId: conversation.id });
    } catch (error) {
      updateStatus(conversation.id, clientId, 'failed');
      setSendError(error instanceof Error ? error.message : 'Message could not be sent');
    }
  };

  const changeDraft = (value: string) => {
    setDraft(conversation.id, value);
    if (value.trim()) websocketManager.send('typing.start', { conversationId: conversation.id });
    window.clearTimeout(typingTimer.current);
    typingTimer.current = window.setTimeout(() => websocketManager.send('typing.stop', { conversationId: conversation.id }), 1_500);
  };

  const insertEmoji = (emoji: string) => {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? draft.length;
    const end = textarea?.selectionEnd ?? draft.length;
    const next = `${draft.slice(0, start)}${emoji}${draft.slice(end)}`;
    changeDraft(next);
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(start + emoji.length, start + emoji.length);
    });
  };

  const chooseFiles = (files: File[]) => {
    const result = validateFiles(files);
    setPendingMedia((current) => [...current, ...result.accepted].slice(0, 4));
    setMediaError(result.errors.join(' · '));
  };

  const startCall = (kind: 'audio' | 'video') => {
    if (!conversation.participantId) return;
    void callController.start({
      conversationId: conversation.id,
      participantId: conversation.participantId,
      participantName: conversation.title,
      participantAvatarUrl: conversation.avatarUrl,
      kind,
    });
  };

  const loadOlder = async () => {
    const cursor = olderRequested ? olderCursor : messages.data?.nextCursor || null;
    if (!cursor || loadingOlder) return;
    const viewport = historyRef.current;
    const previousHeight = viewport?.scrollHeight || 0;
    const previousTop = viewport?.scrollTop || 0;
    preserveScrollRef.current = true;
    setLoadingOlder(true);
    setOlderError('');
    try {
      const page = await chatService.messages(conversation.id, cursor);
      setOlderMessages((current) => [...page.items, ...current]);
      setOlderCursor(page.nextCursor || null);
      setOlderRequested(true);
      requestAnimationFrame(() => {
        if (viewport) viewport.scrollTop = previousTop + viewport.scrollHeight - previousHeight;
        preserveScrollRef.current = false;
      });
    } catch (error) {
      preserveScrollRef.current = false;
      setOlderError(toApiProblem(error).message);
    } finally {
      setLoadingOlder(false);
    }
  };

  const hasOlder = olderRequested ? Boolean(olderCursor) : Boolean(messages.data?.nextCursor);

  return <div className="flex h-full flex-col bg-[var(--chat-bg)]" onDragOver={(event)=>{event.preventDefault();event.dataTransfer.dropEffect='copy'}} onDrop={(event)=>{event.preventDefault();chooseFiles([...event.dataTransfer.files])}}><header className="flex h-[72px] items-center gap-3 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--panel)_94%,transparent)] px-4 backdrop-blur-xl sm:px-5"><Button variant="ghost" className="size-9 p-0 md:hidden" onClick={back} aria-label="Back to conversations"><ArrowLeft className="size-5"/></Button><span className="relative grid size-11 place-items-center overflow-hidden rounded-[17px] bg-[linear-gradient(145deg,var(--panel-soft),var(--panel-2))] text-sm font-bold ring-1 ring-inset ring-white/5">{conversation.avatarUrl?<img src={conversation.avatarUrl} alt="" className="size-full object-cover"/>:initials(conversation.title)}{conversation.online&&<span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-[var(--panel)] bg-[var(--brand)]"/>}</span><div className="min-w-0 flex-1"><h2 className="truncate text-[15px] font-semibold">{conversation.title}</h2><p className={cn('mt-0.5 text-[11px]',conversation.online?'text-[var(--brand)]':'muted')}>{typing.length?'Typing…':conversation.kind==='group'?'Group conversation':conversation.online?'Active now':'Offline'}</p></div><div className="flex items-center gap-1 md:mr-12"><Button variant="ghost" className="size-10 rounded-xl p-0" onClick={()=>setGalleryOpen(true)} aria-label="Open media gallery"><GalleryHorizontal className="size-[18px]"/></Button><Button variant="ghost" className="size-10 rounded-xl p-0" disabled={!conversation.participantId||connectionStatus!=='connected'} onClick={()=>startCall('audio')} aria-label="Start audio call"><Phone className="size-[18px]"/></Button><Button variant="ghost" className="size-10 rounded-xl p-0" disabled={!conversation.participantId||connectionStatus!=='connected'} onClick={()=>startCall('video')} aria-label="Start video call"><Video className="size-[18px]"/></Button>{conversation.kind==='group'&&<Button variant="ghost" className="size-10 rounded-xl p-0" onClick={()=>setGroupDetailsOpen(true)} aria-label="Open group details"><MoreHorizontal className="size-5"/></Button>}</div></header>
    <div ref={historyRef} role="log" aria-label="Message history" aria-live="polite" className="chat-canvas scrollbar-thin flex-1 overflow-y-auto p-4 sm:p-6">{messages.isLoading?<LoadingBlock/>:messages.isError?<ErrorState title="Messages unavailable" detail={toApiProblem(messages.error).message} retry={()=>void messages.refetch()}/>:all.length?<div className="mx-auto flex max-w-[840px] flex-col gap-2">{hasOlder&&<div className="mb-2 flex justify-center"><Button variant="ghost" className="rounded-full border border-[var(--border)] bg-[var(--panel)] px-4 text-xs" disabled={loadingOlder} onClick={()=>void loadOlder()}>{loadingOlder?'Loading earlier messages…':'Load earlier messages'}</Button></div>}{olderError&&<div role="alert" className="mb-2 flex items-center justify-center gap-2 text-xs text-[var(--danger)]"><AlertCircle className="size-3.5"/>{olderError}<button className="font-semibold underline" onClick={()=>void loadOlder()}>Retry</button></div>}{all.map((message,index)=>{const previous=all[index-1];const showDate=!previous||new Date(previous.createdAt).toDateString()!==new Date(message.createdAt).toDateString();const own=message.senderId===user.id;return <div key={message.clientId || message.id}>{showDate&&<div className="my-5 flex items-center gap-3" aria-label={new Date(message.createdAt).toLocaleDateString()}><span className="h-px flex-1 bg-[var(--border)]"/><span className="rounded-full border border-[var(--border)] bg-[var(--panel)] px-3 py-1 text-[10px] font-semibold uppercase tracking-[.12em] muted">{formatDay(message.createdAt)}</span><span className="h-px flex-1 bg-[var(--border)]"/></div>}<MessageBubble message={message} own={own} showSender={conversation.kind==='group'&&!own&&(!previous||previous.senderId!==message.senderId||showDate)} retry={()=>void send(message.body,message.clientId)}/></div>})}<div ref={bottomRef}/></div>:<div className="grid h-full place-items-center text-center"><div><span className="mx-auto grid size-16 place-items-center rounded-3xl border border-[var(--border)] bg-[var(--panel)]"><MessageCircleMore className="size-7 text-[var(--brand)]"/></span><p className="mt-4 font-semibold">Begin your conversation</p><p className="mt-1 text-xs muted">Messages are delivered in real time.</p></div></div>}</div>
    <div className="shrink-0 border-t border-[var(--border)] bg-[color-mix(in_srgb,var(--panel)_96%,transparent)] p-2 backdrop-blur-xl sm:px-5 sm:py-4">
      <div className="relative mx-auto max-w-[840px]">
        {pendingMedia.length>0&&<MediaQueue conversationId={conversation.id} items={pendingMedia} onChange={setPendingMedia}/>}
        {voiceOpen&&<VoiceNoteComposer conversationId={conversation.id} onClose={()=>setVoiceOpen(false)}/>}
        {(sendError||mediaError)&&<div role="alert" className="mb-2 flex items-center gap-2 rounded-xl bg-[color-mix(in_srgb,var(--danger)_10%,transparent)] px-3 py-2 text-xs text-[var(--danger)]"><AlertCircle className="size-4"/>{sendError||mediaError}</div>}
        <input ref={fileInputRef} type="file" multiple className="sr-only" accept={['image/*','video/*','.pdf','.txt','.zip','.docx'].join(',')} onChange={(event)=>{chooseFiles([...(event.target.files||[])]);event.target.value=''}}/>
        {emojiOpen&&<EmojiPicker onSelect={insertEmoji} onClose={()=>setEmojiOpen(false)}/>}
        <div className="flex min-w-0 items-end gap-1 rounded-[22px] border border-[var(--border)] bg-[var(--panel-2)] p-1.5 shadow-[0_12px_32px_rgba(0,0,0,.12)] focus-within:border-[color-mix(in_srgb,var(--brand)_45%,var(--border))] sm:gap-2">
          <Button variant="ghost" className="size-10 shrink-0 rounded-2xl p-0" onClick={()=>fileInputRef.current?.click()} aria-label="Add attachment"><Paperclip className="size-[18px]"/></Button>
          <Button variant="ghost" className="size-10 shrink-0 rounded-2xl p-0" onClick={()=>setEmojiOpen((open)=>!open)} aria-label="Add emoji" aria-expanded={emojiOpen}><Smile className="size-[18px]"/></Button>
          <textarea ref={textareaRef} value={draft} onChange={(event)=>changeDraft(event.target.value)} onKeyDown={(event)=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();void send(draft);}}} rows={1} placeholder={connectionStatus==='connected'?'Write a message…':'Waiting for connection…'} aria-label={`Message ${conversation.title}`} className="max-h-32 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-1 py-2 text-sm leading-6 outline-none placeholder:muted"/>
          {draft.trim()?<Button className="size-10 shrink-0 rounded-2xl p-0" disabled={connectionStatus!=='connected'} onClick={()=>void send(draft)} aria-label="Send message"><Send className="size-[18px]"/></Button>:<Button variant="ghost" className="size-10 shrink-0 rounded-2xl p-0" onClick={()=>setVoiceOpen(true)} aria-label="Record voice note"><Mic className="size-[18px]"/></Button>}
        </div>
        <p className="mt-2 hidden px-2 text-[10px] muted sm:block">{connectionStatus==='connected'?'Enter to send · Drop files anywhere in this chat':`Messaging is ${connectionStatus}`}</p>
      </div>
    </div>
    {galleryOpen&&<MediaGallery conversationId={conversation.id} onClose={()=>setGalleryOpen(false)}/>} 
    {conversation.kind==='group'&&<GroupDetails groupId={conversation.id} open={groupDetailsOpen} onClose={()=>setGroupDetailsOpen(false)} onRemoved={back}/>}
  </div>;
}

const EMOJIS = ['😀','😂','😊','😍','🥳','😎','🤔','😢','😡','👍','👎','👏','🙏','💪','🎉','❤️','🔥','✨','✅','🚀','💬','👀','🙌','🤝'];

export function EmojiPicker({onSelect,onClose}:{onSelect:(emoji:string)=>void;onClose:()=>void}) {
  return <div role="dialog" aria-label="Emoji picker" className="absolute bottom-[calc(100%+.5rem)] left-0 z-40 w-[min(20rem,calc(100vw-1rem))] rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-3 shadow-[var(--shadow)]">
    <div className="mb-2 flex items-center justify-between"><strong className="text-xs">Choose an emoji</strong><button type="button" onClick={onClose} className="rounded-lg px-2 py-1 text-xs muted hover:bg-[var(--panel-2)]" aria-label="Close emoji picker">Close</button></div>
    <div className="grid grid-cols-8 gap-1">{EMOJIS.map((emoji)=><button type="button" key={emoji} onClick={()=>onSelect(emoji)} className="grid size-9 place-items-center rounded-lg text-xl hover:bg-[var(--panel-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand)]" aria-label={`Insert ${emoji}`}>{emoji}</button>)}</div>
  </div>;
}

function MessageBubble({message,own,showSender,retry}:{message:Message;own:boolean;showSender?:boolean;retry:()=>void}) {
  return <div className={cn('w-fit max-w-[78%] rounded-[20px] px-3.5 py-2.5 text-sm leading-5 shadow-[0_5px_16px_rgba(0,0,0,.08)]',own?'ml-auto rounded-br-md bg-[var(--brand)] text-[var(--brand-ink)]':'rounded-bl-md border border-[var(--border)] bg-[var(--panel)]',message.status==='failed'&&'ring-1 ring-[var(--danger)]')}>{showSender&&<div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-[var(--violet)]">{message.senderAvatarUrl&&<img src={message.senderAvatarUrl} alt="" className="size-4 rounded-full object-cover"/>}{message.senderName||'Group member'}</div>}{message.attachments?.map(attachment=><div key={attachment.id} className="mb-2"><MediaMessage attachment={attachment}/></div>)}<p className="whitespace-pre-wrap break-words">{message.body}</p><span className="mt-1 flex items-center justify-end gap-1 text-[9px] font-medium opacity-65">{new Date(message.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}{own&&<MessageState message={message} retry={retry}/>}</span></div>;
}

function formatDay(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

function MessageState({message,retry}:{message:Message;retry:()=>void}) {
  if (message.status==='failed') return <button onClick={retry} className="ml-1 inline-flex items-center gap-1 font-semibold text-[var(--danger)]" aria-label="Retry failed message"><AlertCircle className="size-3"/><RotateCcw className="size-3"/></button>;
  if (message.status==='read') return <CheckCheck className="size-3.5 text-violet-700" aria-label="Read"/>;
  if (message.status==='delivered') return <CheckCheck className="size-3.5" aria-label="Delivered"/>;
  if (message.status==='sent') return <Check className="size-3.5" aria-label="Server accepted"/>;
  return <span className="size-2 animate-pulse rounded-full bg-current" aria-label="Sending"/>;
}
