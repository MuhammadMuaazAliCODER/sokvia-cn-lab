import { create } from 'zustand';
import type { ConnectionStatus, Message, MessageStatus } from '../types/contracts';

interface ChatState {
  connectionStatus: ConnectionStatus;
  drafts: Record<string, string>;
  typing: Record<string, string[]>;
  presence: Record<string, { online: boolean; lastSeen?: string }>;
  liveMessages: Record<string, Message[]>;
  seenEventIds: string[];
  setConnectionStatus: (status: ConnectionStatus) => void;
  setDraft: (id: string, value: string) => void;
  addLiveMessage: (message: Message) => void;
  updateMessageStatus: (conversationId: string, clientOrMessageId: string, status: MessageStatus, serverMessage?: Message) => void;
  setTyping: (conversationId: string, userId: string, active: boolean) => void;
  setPresence: (userId: string, online: boolean, lastSeen?: string) => void;
  setPresenceSnapshot: (onlineUserIds: string[]) => void;
  clearRealtimeTransient: () => void;
  markEventSeen: (id: string) => boolean;
  reset: () => void;
}

export const useChatStore = create<ChatState>((set, get) => ({
  connectionStatus: 'idle', drafts: {}, typing: {}, presence: {}, liveMessages: {}, seenEventIds: [],
  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
  setDraft: (id, value) => set((state) => ({ drafts: { ...state.drafts, [id]: value } })),
  addLiveMessage: (message) => set((state) => {
    const current = state.liveMessages[message.conversationId] || [];
    const index = current.findIndex((item) => item.id === message.id || item.clientId === message.clientId);
    const next = index >= 0 ? current.map((item, itemIndex) => itemIndex === index ? { ...item, ...message } : item) : [...current, message];
    return { liveMessages: { ...state.liveMessages, [message.conversationId]: next } };
  }),
  updateMessageStatus: (conversationId, clientOrMessageId, status, serverMessage) => set((state) => ({
    liveMessages: {
      ...state.liveMessages,
      [conversationId]: (state.liveMessages[conversationId] || []).map((message) => message.id === clientOrMessageId || message.clientId === clientOrMessageId ? { ...message, ...serverMessage, status } : message),
    },
  })),
  setTyping: (conversationId, userId, active) => set((state) => {
    const current = state.typing[conversationId] || [];
    const next = active ? Array.from(new Set([...current, userId])) : current.filter((id) => id !== userId);
    return { typing: { ...state.typing, [conversationId]: next } };
  }),
  setPresence: (userId, online, lastSeen) => set((state) => ({ presence: { ...state.presence, [userId]: { online, lastSeen } } })),
  setPresenceSnapshot: (onlineUserIds) => set((state) => {
    const online = new Set(onlineUserIds);
    const presence = Object.fromEntries(
      Object.entries(state.presence).map(([userId, value]) => [userId, { ...value, online: online.has(userId) }]),
    );
    for (const userId of online) presence[userId] = { ...presence[userId], online: true };
    return { presence };
  }),
  clearRealtimeTransient: () => set((state) => ({
    typing: {},
    presence: Object.fromEntries(Object.entries(state.presence).map(([userId, value]) => [userId, { ...value, online: false }])),
  })),
  markEventSeen: (id) => {
    if (get().seenEventIds.includes(id)) return false;
    set((state) => ({ seenEventIds: [...state.seenEventIds.slice(-499), id] }));
    return true;
  },
  reset: () => set({ connectionStatus: 'idle', drafts: {}, typing: {}, presence: {}, liveMessages: {}, seenEventIds: [] }),
}));
