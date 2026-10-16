import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '../stores/auth-store';
import { useChatStore } from '../stores/chat-store';
import { api } from './api';
import { WebSocketManager } from './websocket-manager';

vi.mock('./api', () => ({ api: { post: vi.fn() } }));

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  readyState = FakeWebSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  sent: string[] = [];

  constructor(public url: string) { FakeWebSocket.instances.push(this); }
  send(value: string) { this.sent.push(value); }
  close() { this.readyState = 3; this.onclose?.(); }
}

describe('WebSocketManager reconnect state', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    vi.stubGlobal('WebSocket', FakeWebSocket);
    vi.mocked(api.post).mockResolvedValue({ data: { ticket: 'test-ticket' } });
    useAuthStore.getState().setSession({ id: 'user-a', username: 'user_a', displayName: 'User A', email: 'a@example.com', role: 'user', status: 'active' }, 'access-token');
    useChatStore.getState().reset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    useAuthStore.getState().clearSession();
  });

  it('moves through connected and reconnecting states after a disconnect', async () => {
    const manager = new WebSocketManager();
    await manager.connect();
    const first = FakeWebSocket.instances[0];
    first.readyState = FakeWebSocket.OPEN;
    first.onopen?.();
    expect(useChatStore.getState().connectionStatus).toBe('connected');

    first.onclose?.();
    expect(useChatStore.getState().connectionStatus).toBe('reconnecting');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(api.post).toHaveBeenCalledTimes(2);
    manager.disconnect();
  });

  it('sends each receipt only once per session', async () => {
    const manager = new WebSocketManager();
    await manager.connect();
    const socket = FakeWebSocket.instances[0];
    socket.readyState = FakeWebSocket.OPEN;
    socket.onopen?.();

    expect(manager.sendReceipt('message.read', 'message-1')).toBe(true);
    expect(manager.sendReceipt('message.read', 'message-1')).toBe(true);
    expect(manager.sendReceipt('message.delivered', 'message-1')).toBe(true);

    const events = socket.sent.map((value) => JSON.parse(value) as { type: string });
    expect(events.filter((event) => event.type === 'message.read')).toHaveLength(1);
    expect(events.filter((event) => event.type === 'message.delivered')).toHaveLength(1);
    manager.disconnect();
  });
});
