import { callService } from '../../services/endpoints';
import { websocketManager } from '../../services/websocket-manager';
import { useCallStore } from '../../stores/call-store';
import type { CallConfig, CallKind, IncomingCallPayload, WsEnvelope } from '../../types/contracts';
import { mediaErrorMessage, WebRtcCall } from './webrtc-manager';

interface StartCallInput {
  conversationId: string;
  participantId: string;
  participantName: string;
  participantAvatarUrl?: string;
  kind: CallKind;
}

const CALL_ERRORS: Record<string, string> = {
  USER_BUSY: 'This person is already in another call.',
  USER_UNAVAILABLE: 'This person is currently unavailable.',
  CALL_RATE_LIMITED: 'Too many call attempts. Please wait a minute and try again.',
  CALL_NOT_ALLOWED: 'This call is not authorized.',
  STALE_CALL: 'This call request is no longer valid.',
  CALL_SERVICE_UNAVAILABLE: 'Calling is temporarily unavailable.',
};

class CallController {
  private rtc: WebRtcCall | null = null;
  private config: CallConfig | null = null;
  private localIce: RTCIceCandidateInit[] = [];
  private remoteIce: RTCIceCandidateInit[] = [];
  private signalingReady = false;
  private connectedSent = false;
  private disconnectTimer?: number;
  private clearTimer?: number;
  private mounted = false;

  mount() {
    if (this.mounted) return () => undefined;
    this.mounted = true;
    window.addEventListener('sokvia:event', this.onEvent);
    window.addEventListener('sokvia:connection-lost', this.onConnectionLost);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    return () => {
      this.mounted = false;
      window.removeEventListener('sokvia:event', this.onEvent);
      window.removeEventListener('sokvia:connection-lost', this.onConnectionLost);
      window.removeEventListener('beforeunload', this.onBeforeUnload);
      this.dispose();
    };
  }

  async start(input: StartCallInput) {
    if (useCallStore.getState().active) return;
    const callId = crypto.randomUUID();
    useCallStore.getState().setOutgoing({ callId, ...input });
    try {
      await this.ensureConfig();
      this.rtc = this.createRtc(callId);
      const { offer, localStream } = await this.rtc.createOffer(input.kind);
      useCallStore.getState().patch({ localStream, status: 'outgoing' });
      if (!websocketManager.send('call.offer', {
        callId, conversationId: input.conversationId, targetUserId: input.participantId,
        kind: input.kind, sdp: offer,
      })) throw new Error('The real-time connection is unavailable.');
      this.signalingReady = true;
      this.flushLocalIce(callId);
    } catch (error) {
      this.finish('failed', mediaErrorMessage(error, input.kind));
    }
  }

  async accept() {
    const call = useCallStore.getState().active;
    if (!call || call.direction !== 'incoming' || !call.incomingOffer) return;
    useCallStore.getState().patch({ status: 'connecting', error: undefined });
    try {
      await this.ensureConfig();
      this.rtc = this.createRtc(call.callId);
      const { answer, localStream } = await this.rtc.createAnswer(call.kind, call.incomingOffer);
      useCallStore.getState().patch({ localStream });
      for (const candidate of this.remoteIce.splice(0)) await this.rtc.addIce(candidate);
      if (!websocketManager.send('call.answer', { callId: call.callId, sdp: answer })) {
        throw new Error('The real-time connection is unavailable.');
      }
      this.signalingReady = true;
      this.flushLocalIce(call.callId);
    } catch (error) {
      this.rtc?.dispose();
      this.rtc = null;
      this.localIce = [];
      this.signalingReady = false;
      useCallStore.getState().patch({
        status: 'ringing',
        localStream: undefined,
        error: mediaErrorMessage(error, call.kind),
      });
    }
  }

  reject() {
    const call = useCallStore.getState().active;
    if (!call) return;
    websocketManager.send('call.reject', { callId: call.callId });
    this.finish('declined');
  }

  end() {
    const call = useCallStore.getState().active;
    if (!call) return;
    if (call.direction === 'outgoing' && ['outgoing', 'ringing'].includes(call.status)) {
      websocketManager.send('call.cancel', { callId: call.callId });
    } else if (call.direction === 'incoming' && call.status === 'ringing') {
      websocketManager.send('call.reject', { callId: call.callId });
    } else {
      websocketManager.send('call.end', { callId: call.callId });
    }
    this.finish('ended');
  }

  toggleMute() {
    const call = useCallStore.getState().active;
    if (!call) return;
    this.rtc?.setMuted(!call.muted);
    useCallStore.getState().patch({ muted: !call.muted });
  }

  toggleCamera() {
    const call = useCallStore.getState().active;
    if (!call || call.kind !== 'video') return;
    this.rtc?.setCamera(!call.cameraEnabled);
    useCallStore.getState().patch({ cameraEnabled: !call.cameraEnabled });
  }

  async switchCamera(deviceId?: string) {
    const stream = await this.rtc?.switchCamera(deviceId);
    if (stream) useCallStore.getState().patch({ localStream: stream });
  }

  private createRtc(callId: string) {
    if (!this.config) throw new Error('Call configuration has not loaded.');
    return new WebRtcCall(this.config.iceServers, {
      onIceCandidate: (candidate) => {
        if (this.signalingReady) websocketManager.send('call.ice', { callId, candidate });
        else this.localIce.push(candidate);
      },
      onRemoteStream: (remoteStream) => useCallStore.getState().patch({ remoteStream }),
      onConnectionState: (state) => this.onPeerState(callId, state),
      onLocalTrackEnded: (kind) => {
        websocketManager.send('call.failed', { callId });
        this.finish('failed', `Your ${kind === 'video' ? 'camera' : 'microphone'} disconnected during the call.`);
      },
    });
  }

  private async ensureConfig() {
    this.config ??= await callService.config();
  }

  private flushLocalIce(callId: string) {
    for (const candidate of this.localIce.splice(0)) {
      websocketManager.send('call.ice', { callId, candidate });
    }
  }

  private onPeerState(callId: string, state: RTCPeerConnectionState) {
    const call = useCallStore.getState().active;
    if (!call || call.callId !== callId) return;
    if (state === 'connected') {
      window.clearTimeout(this.disconnectTimer);
      useCallStore.getState().patch({ status: 'connected', startedAt: call.startedAt || Date.now(), error: undefined });
      if (!this.connectedSent) {
        this.connectedSent = true;
        websocketManager.send('call.connected', { callId });
      }
    } else if (state === 'disconnected') {
      useCallStore.getState().patch({ error: 'Connection interrupted. Reconnecting…' });
      this.disconnectTimer = window.setTimeout(() => {
        websocketManager.send('call.failed', { callId });
        this.finish('failed', 'The call ended because the network connection was lost.');
      }, 8_000);
    } else if (state === 'failed') {
      websocketManager.send('call.failed', { callId });
      this.finish('failed', 'A direct media connection could not be established. Check your network or TURN configuration.');
    }
  }

  private onEvent = (raw: Event) => {
    const event = (raw as CustomEvent<WsEnvelope>).detail;
    const payload = event.payload as Record<string, unknown>;
    const callId = String(payload.callId || '');
    const current = useCallStore.getState().active;
    if (event.type === 'call.incoming') {
      if (current) {
        websocketManager.send('call.reject', { callId });
        return;
      }
      useCallStore.getState().setIncoming(payload as unknown as IncomingCallPayload);
      void this.ensureConfig().catch(() => {
        useCallStore.getState().patch({ error: 'Call configuration is temporarily unavailable.' });
      });
      return;
    }
    if (!current || current.callId !== callId) return;
    if (event.type === 'call.ringing') {
      useCallStore.getState().patch({ status: 'ringing' });
    } else if (event.type === 'call.answer') {
      useCallStore.getState().patch({ status: 'connecting' });
      void this.rtc?.acceptAnswer(payload.sdp as RTCSessionDescriptionInit).catch(() => {
        websocketManager.send('call.failed', { callId });
        this.finish('failed', 'The remote call answer was invalid.');
      });
    } else if (event.type === 'call.ice') {
      const candidate = payload.candidate as RTCIceCandidateInit;
      if (this.rtc) void this.rtc.addIce(candidate).catch(() => undefined);
      else this.remoteIce.push(candidate);
    } else if (event.type === 'call.connected') {
      useCallStore.getState().patch({ status: 'connected', startedAt: current.startedAt || Date.now(), error: undefined });
    } else if (event.type === 'call.error') {
      this.finish('failed', CALL_ERRORS[String(payload.code)] || 'The call could not be completed.');
    } else if (event.type === 'call.declined') {
      this.finish('declined');
    } else if (event.type === 'call.missed') {
      this.finish('missed');
    } else if (event.type === 'call.ended' || event.type === 'call.failed' || event.type === 'call.taken') {
      this.finish(String(payload.reason || (event.type === 'call.taken' ? 'answered elsewhere' : 'ended')),
        event.type === 'call.failed' ? 'The call connection failed.' : undefined);
    }
  };

  private onConnectionLost = () => {
    if (useCallStore.getState().active) this.finish('disconnected', 'The signaling connection was lost.');
  };

  private onBeforeUnload = () => {
    const call = useCallStore.getState().active;
    if (call) websocketManager.send('call.end', { callId: call.callId });
    this.dispose();
  };

  private finish(outcome: string, error?: string) {
    window.clearTimeout(this.disconnectTimer);
    this.dispose();
    const active = useCallStore.getState().active;
    if (!active) return;
    useCallStore.getState().patch({ status: 'ended', outcome, error, localStream: undefined, remoteStream: undefined });
    window.clearTimeout(this.clearTimer);
    this.clearTimer = window.setTimeout(() => useCallStore.getState().clear(), error ? 6_000 : 3_000);
  }

  private dispose() {
    this.rtc?.dispose();
    this.rtc = null;
    this.localIce = [];
    this.remoteIce = [];
    this.signalingReady = false;
    this.connectedSent = false;
  }

  async prepare() {
    await this.ensureConfig();
  }
}

export const callController = new CallController();
