import { create } from 'zustand';
import type { CallKind, CallStatus, IncomingCallPayload } from '../types/contracts';

export interface ActiveCall {
  callId: string;
  conversationId: string;
  participantId: string;
  participantName: string;
  participantAvatarUrl?: string;
  kind: CallKind;
  direction: 'incoming' | 'outgoing';
  status: CallStatus;
  incomingOffer?: RTCSessionDescriptionInit;
  localStream?: MediaStream;
  remoteStream?: MediaStream;
  startedAt?: number;
  muted: boolean;
  cameraEnabled: boolean;
  error?: string;
  outcome?: string;
}

interface CallState {
  active: ActiveCall | null;
  setOutgoing: (call: Omit<ActiveCall, 'direction' | 'status' | 'muted' | 'cameraEnabled'>) => void;
  setIncoming: (payload: IncomingCallPayload) => void;
  patch: (value: Partial<ActiveCall>) => void;
  clear: () => void;
}

export const useCallStore = create<CallState>((set) => ({
  active: null,
  setOutgoing: (call) => set({ active: {
    ...call, direction: 'outgoing', status: 'outgoing', muted: false,
    cameraEnabled: call.kind === 'video',
  } }),
  setIncoming: (payload) => set({ active: {
    callId: payload.callId,
    conversationId: payload.conversationId,
    participantId: payload.callerId,
    participantName: payload.callerName,
    participantAvatarUrl: payload.callerAvatarUrl,
    kind: payload.kind,
    direction: 'incoming',
    status: 'ringing',
    incomingOffer: payload.sdp,
    muted: false,
    cameraEnabled: payload.kind === 'video',
  } }),
  patch: (value) => set((state) => ({ active: state.active ? { ...state.active, ...value } : null })),
  clear: () => set({ active: null }),
}));
