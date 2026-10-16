import { beforeEach, describe, expect, it } from 'vitest';
import type { Message } from '../types/contracts';
import { useChatStore } from './chat-store';

const optimistic: Message = {
  id: 'local-client-1',
  conversationId: 'conversation-1',
  senderId: 'user-a',
  clientId: 'client-1',
  body: 'hello',
  createdAt: '2026-01-01T00:00:00Z',
  status: 'sending',
};

describe('chat store', () => {
  beforeEach(() => useChatStore.getState().reset());

  it('reconciles optimistic messages without rendering duplicates', () => {
    useChatStore.getState().addLiveMessage(optimistic);
    useChatStore.getState().addLiveMessage({ ...optimistic, id: 'server-1', status: 'sent' });
    const messages = useChatStore.getState().liveMessages['conversation-1'];
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ id: 'server-1', clientId: 'client-1', status: 'sent' });

    useChatStore.getState().updateMessageStatus('conversation-1', 'server-1', 'read');
    expect(useChatStore.getState().liveMessages['conversation-1'][0].status).toBe('read');
  });

  it('clears typing and stale online state after disconnect', () => {
    useChatStore.getState().setTyping('conversation-1', 'user-b', true);
    useChatStore.getState().setPresence('user-b', true);
    useChatStore.getState().clearRealtimeTransient();
    expect(useChatStore.getState().typing).toEqual({});
    expect(useChatStore.getState().presence['user-b'].online).toBe(false);
  });
});
