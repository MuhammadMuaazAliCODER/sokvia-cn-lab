import { config } from '../lib/config';
import { useChatStore } from '../stores/chat-store';
import { useAuthStore } from '../stores/auth-store';
import { api } from './api';
import type { Message, MessageReceipt, WsEnvelope } from '../types/contracts';

interface PendingRequest {
  resolve: (message: Message) => void;
  reject: (error: Error) => void;
  timer: number;
}

interface PendingUpload {
  resolve: (message: Message) => void;
  reject: (error: Error) => void;
  ready: Promise<number>;
  markReady: (chunkBytes: number) => void;
  failReady: (error: Error) => void;
  receivedBytes: number;
  progressWaiters: Array<{ target: number; resolve: () => void }>;
  onProgress: (progress: number, phase?: string) => void;
  timer: number;
}

export interface UploadOptions {
  transferId?: string;
  clientId?: string;
  caption?: string;
  duration?: number;
  onProgress?: (progress: number, phase?: string) => void;
}

export class WebSocketManager {
  private socket: WebSocket | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer?: number;
  private heartbeatTimer?: number;
  private manuallyClosed = false;
  private pending = new Map<string, PendingRequest>();
  private typingTimers = new Map<string, number>();
  private sentReceipts = new Set<string>();
  private uploads = new Map<string, PendingUpload>();

  async connect() {
    if (this.socket?.readyState === WebSocket.OPEN || this.socket?.readyState === WebSocket.CONNECTING) return;
    this.manuallyClosed = false;
    useChatStore.getState().setConnectionStatus(this.reconnectAttempt ? 'reconnecting' : 'connecting');
    try {
      const { data } = await api.post<{ ticket: string }>('/auth/ws-ticket');
      const url = new URL(config.wsUrl);
      url.searchParams.set('ticket', data.ticket);
      this.socket = new WebSocket(url);
      this.socket.onopen = () => {
        this.reconnectAttempt = 0;
        useChatStore.getState().setConnectionStatus('connected');
        this.startHeartbeat();
      };
      this.socket.onmessage = (event) => this.onMessage(event.data as string);
      this.socket.onerror = () => useChatStore.getState().setConnectionStatus('error');
      this.socket.onclose = () => {
        this.socket = null;
        window.clearInterval(this.heartbeatTimer);
        window.dispatchEvent(new Event('sokvia:connection-lost'));
        useChatStore.getState().clearRealtimeTransient();
        this.rejectPending('Connection interrupted before the server acknowledged the message');
        if (!this.manuallyClosed && useAuthStore.getState().user) this.scheduleReconnect();
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  send<T>(type: string, payload: T, correlationId = crypto.randomUUID()) {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify({ id: crypto.randomUUID(), type, timestamp: new Date().toISOString(), correlationId, payload }));
    return true;
  }

  sendMessage(conversationId: string, body: string, clientId: string, replyToId?: string) {
    const correlationId = crypto.randomUUID();
    return new Promise<Message>((resolve, reject) => {
      if (!this.send('message.send', { conversationId, body, clientId, replyToId }, correlationId)) {
        reject(new Error('Messaging connection is unavailable'));
        return;
      }
      const timer = window.setTimeout(() => {
        this.pending.delete(correlationId);
        reject(new Error('The server did not acknowledge the message'));
      }, 12_000);
      this.pending.set(correlationId, { resolve, reject, timer });
    });
  }

  sendReceipt(type: 'message.delivered' | 'message.read', messageId: string) {
    const key = `${type}:${messageId}`;
    if (this.sentReceipts.has(key)) return true;
    const sent = this.send(type, { messageId });
    if (sent) {
      this.sentReceipts.add(key);
      if (this.sentReceipts.size > 1_000) {
        this.sentReceipts.delete(this.sentReceipts.values().next().value!);
      }
    }
    return sent;
  }

  async uploadFile(conversationId: string, file: File, options: UploadOptions = {}) {
    if (this.socket?.readyState !== WebSocket.OPEN) throw new Error('Messaging connection is unavailable');
    const transferId = options.transferId || crypto.randomUUID();
    const clientId = options.clientId || crypto.randomUUID();
    const bytes = await file.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const sha256 = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
    let markReady!: (chunkBytes: number) => void;
    let failReady!: (error: Error) => void;
    const ready = new Promise<number>((resolve, reject) => { markReady = resolve; failReady = reject; });
    const completion = new Promise<Message>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.uploads.delete(transferId);
        reject(new Error('The media transfer timed out'));
      }, 180_000);
      this.uploads.set(transferId, {
        resolve, reject, ready, markReady, failReady, receivedBytes: 0, progressWaiters: [],
        onProgress: options.onProgress || (() => undefined), timer,
      });
    });
    if (!this.send('file.start', {
      transferId, conversationId, clientId, filename: file.name,
      contentType: file.type, bytes: file.size, sha256,
      caption: options.caption || '', duration: options.duration,
    })) {
      this.failUpload(transferId, 'Messaging connection is unavailable');
      return completion;
    }
    try {
      const chunkBytes = await ready;
      for (let offset = 0, sequence = 0; offset < file.size; offset += chunkBytes, sequence += 1) {
        const chunk = new Uint8Array(bytes.slice(offset, Math.min(file.size, offset + chunkBytes)));
        this.socket!.send(this.encodeFileChunk(transferId, sequence, chunk));
        await this.waitForUploadBytes(transferId, Math.min(file.size, offset + chunk.length));
      }
      this.send('file.complete', { transferId });
    } catch (error) {
      this.failUpload(transferId, error instanceof Error ? error.message : 'Media transfer failed');
    }
    return completion;
  }

  cancelUpload(transferId: string) {
    this.send('file.cancel', { transferId });
    this.failUpload(transferId, 'Upload cancelled');
  }

  disconnect() {
    this.manuallyClosed = true;
    window.clearTimeout(this.reconnectTimer);
    window.clearInterval(this.heartbeatTimer);
    if (this.socket) window.dispatchEvent(new Event('sokvia:connection-lost'));
    this.socket?.close(1000, 'Client logout');
    this.socket = null;
    this.rejectPending('Connection closed');
    this.sentReceipts.clear();
    for (const transferId of this.uploads.keys()) this.failUpload(transferId, 'Connection closed during upload');
    useChatStore.getState().setConnectionStatus('idle');
  }

  private onMessage(raw: string) {
    try {
      const event = JSON.parse(raw) as WsEnvelope;
      if (!event.id || !event.type || !useChatStore.getState().markEventSeen(event.id)) return;
      const store = useChatStore.getState();
      const currentUserId = useAuthStore.getState().user?.id;

      if (event.type === 'message.accepted') {
        const message = event.payload as Message;
        store.addLiveMessage(message);
        const request = event.correlationId ? this.pending.get(event.correlationId) : undefined;
        if (request) {
          window.clearTimeout(request.timer);
          this.pending.delete(event.correlationId!);
          request.resolve(message);
        }
      }
      if (event.type === 'message.created') {
        const message = event.payload as Message;
        store.addLiveMessage(message);
        if (currentUserId && message.senderId !== currentUserId) {
          this.sendReceipt('message.delivered', message.id);
        }
      }
      if (event.type === 'message.failed') {
        const payload = event.payload as { clientId: string; code?: string };
        for (const [correlationId, request] of this.pending) {
          if (correlationId !== event.correlationId) continue;
          window.clearTimeout(request.timer);
          this.pending.delete(correlationId);
          request.reject(new Error(payload.code || 'Message rejected'));
        }
      }
      if (event.type === 'message.delivered' || event.type === 'message.read') {
        const receipt = event.payload as MessageReceipt;
        store.updateMessageStatus(receipt.conversationId, receipt.messageId, receipt.status);
      }
      if (event.type === 'typing.started' || event.type === 'typing.stopped') {
        const payload = event.payload as { conversationId: string; userId: string };
        const key = `${payload.conversationId}:${payload.userId}`;
        window.clearTimeout(this.typingTimers.get(key));
        store.setTyping(payload.conversationId, payload.userId, event.type === 'typing.started');
        if (event.type === 'typing.started') {
          this.typingTimers.set(key, window.setTimeout(() => {
            useChatStore.getState().setTyping(payload.conversationId, payload.userId, false);
            this.typingTimers.delete(key);
          }, 5_000));
        }
      }
      if (event.type === 'presence.changed') {
        const payload = event.payload as { userId: string; online: boolean; lastSeen?: string };
        store.setPresence(payload.userId, payload.online, payload.lastSeen);
      }
      if (event.type === 'presence.snapshot') {
        const payload = event.payload as { onlineUserIds?: string[] };
        store.setPresenceSnapshot(Array.isArray(payload.onlineUserIds) ? payload.onlineUserIds : []);
      }
      if (event.type === 'file.ready') {
        const payload = event.payload as { transferId: string; chunkBytes: number };
        this.uploads.get(payload.transferId)?.markReady(payload.chunkBytes);
      }
      if (event.type === 'file.progress') {
        const payload = event.payload as { transferId: string; receivedBytes: number; progress: number; phase?: string };
        const upload = this.uploads.get(payload.transferId);
        if (upload) {
          upload.receivedBytes = payload.receivedBytes;
          upload.onProgress(payload.progress, payload.phase);
          const ready = upload.progressWaiters.filter((waiter) => waiter.target <= payload.receivedBytes);
          upload.progressWaiters = upload.progressWaiters.filter((waiter) => waiter.target > payload.receivedBytes);
          ready.forEach((waiter) => waiter.resolve());
        }
      }
      if (event.type === 'file.complete') {
        const payload = event.payload as { transferId: string; message: Message };
        const upload = this.uploads.get(payload.transferId);
        if (upload) {
          window.clearTimeout(upload.timer);
          this.uploads.delete(payload.transferId);
          store.addLiveMessage(payload.message);
          upload.resolve(payload.message);
        }
      }
      if (event.type === 'file.error' || event.type === 'file.cancelled') {
        const payload = event.payload as { transferId: string; code?: string };
        this.failUpload(payload.transferId, payload.code || 'Upload cancelled');
      }
      window.dispatchEvent(new CustomEvent('sokvia:event', { detail: event }));
    } catch {
      // Invalid frames are ignored; server-side validation remains authoritative.
    }
  }

  private startHeartbeat() {
    window.clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = window.setInterval(() => this.send('ping', {}), 25_000);
  }

  private rejectPending(message: string) {
    for (const request of this.pending.values()) {
      window.clearTimeout(request.timer);
      request.reject(new Error(message));
    }
    this.pending.clear();
  }

  private scheduleReconnect() {
    useChatStore.getState().setConnectionStatus(navigator.onLine ? 'reconnecting' : 'offline');
    const delay = Math.min(30_000, 1_000 * 2 ** Math.min(this.reconnectAttempt, 5)) * (0.8 + Math.random() * 0.4);
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => void this.connect(), delay);
  }

  private encodeFileChunk(transferId: string, sequence: number, chunk: Uint8Array) {
    const packet = new Uint8Array(44 + chunk.length);
    packet.set([0x53, 0x4b, 0x46, 0x43]);
    packet.set(new TextEncoder().encode(transferId), 4);
    new DataView(packet.buffer).setUint32(40, sequence, false);
    packet.set(chunk, 44);
    return packet;
  }

  private waitForUploadBytes(transferId: string, target: number) {
    const upload = this.uploads.get(transferId);
    if (!upload) return Promise.reject(new Error('Transfer no longer exists'));
    if (upload.receivedBytes >= target) return Promise.resolve();
    return new Promise<void>((resolve) => upload.progressWaiters.push({ target, resolve }));
  }

  private failUpload(transferId: string, message: string) {
    const upload = this.uploads.get(transferId);
    if (!upload) return;
    window.clearTimeout(upload.timer);
    this.uploads.delete(transferId);
    upload.failReady(new Error(message));
    upload.reject(new Error(message));
    upload.progressWaiters.forEach((waiter) => waiter.resolve());
  }
}

export const websocketManager = new WebSocketManager();
