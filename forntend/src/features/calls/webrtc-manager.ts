import type { CallKind, IceServerConfig } from '../../types/contracts';

interface WebRtcCallbacks {
  onIceCandidate: (candidate: RTCIceCandidateInit) => void;
  onRemoteStream: (stream: MediaStream) => void;
  onConnectionState: (state: RTCPeerConnectionState) => void;
  onLocalTrackEnded: (kind: 'audio' | 'video') => void;
}

export class WebRtcCall {
  private peer: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream = new MediaStream();
  private pendingIce: RTCIceCandidateInit[] = [];
  private disposed = false;

  constructor(
    private readonly iceServers: IceServerConfig[],
    private readonly callbacks: WebRtcCallbacks,
  ) {}

  async createOffer(kind: CallKind) {
    await this.acquireMedia(kind);
    this.createPeer();
    this.addLocalTracks();
    const offer = await this.peer!.createOffer();
    await this.peer!.setLocalDescription(offer);
    return { offer: this.peer!.localDescription!.toJSON(), localStream: this.localStream! };
  }

  async createAnswer(kind: CallKind, offer: RTCSessionDescriptionInit) {
    await this.acquireMedia(kind);
    this.createPeer();
    this.addLocalTracks();
    await this.peer!.setRemoteDescription(offer);
    await this.flushIce();
    const answer = await this.peer!.createAnswer();
    await this.peer!.setLocalDescription(answer);
    return { answer: this.peer!.localDescription!.toJSON(), localStream: this.localStream! };
  }

  async acceptAnswer(answer: RTCSessionDescriptionInit) {
    if (!this.peer || this.disposed) throw new Error('The call is no longer active.');
    if (this.peer.remoteDescription) return;
    await this.peer.setRemoteDescription(answer);
    await this.flushIce();
  }

  async addIce(candidate: RTCIceCandidateInit) {
    if (this.disposed) return;
    if (!this.peer?.remoteDescription) {
      this.pendingIce.push(candidate);
      return;
    }
    await this.peer.addIceCandidate(candidate);
  }

  setMuted(muted: boolean) {
    this.localStream?.getAudioTracks().forEach((track) => { track.enabled = !muted; });
  }

  setCamera(enabled: boolean) {
    this.localStream?.getVideoTracks().forEach((track) => { track.enabled = enabled; });
  }

  async switchCamera(deviceId?: string) {
    if (!this.peer || !this.localStream) throw new Error('No active video call.');
    const current = this.localStream.getVideoTracks()[0];
    if (!current) throw new Error('No camera is active.');
    const facingMode = current.getSettings().facingMode === 'environment' ? 'user' : 'environment';
    const replacement = (await navigator.mediaDevices.getUserMedia({
      video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: facingMode } },
      audio: false,
    })).getVideoTracks()[0];
    const sender = this.peer.getSenders().find((item) => item.track?.kind === 'video');
    await sender?.replaceTrack(replacement);
    current.onended = null;
    current.stop();
    this.localStream.removeTrack(current);
    this.localStream.addTrack(replacement);
    return this.localStream;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.pendingIce = [];
    this.localStream?.getTracks().forEach((track) => { track.onended = null; track.stop(); });
    this.remoteStream.getTracks().forEach((track) => track.stop());
    if (this.peer) {
      this.peer.onicecandidate = null;
      this.peer.ontrack = null;
      this.peer.onconnectionstatechange = null;
      this.peer.close();
    }
    this.peer = null;
    this.localStream = null;
  }

  private async acquireMedia(kind: CallKind) {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Audio and video calls are not supported by this browser.');
    }
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({
        audio,
        video: kind === 'video' ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false,
      });
    } catch (error) {
      if (kind !== 'video' || !(error instanceof DOMException) || error.name !== 'OverconstrainedError') throw error;
      this.localStream = await navigator.mediaDevices.getUserMedia({ audio, video: true });
    }
    this.localStream.getTracks().forEach((track) => {
      track.onended = () => {
        if (!this.disposed) this.callbacks.onLocalTrackEnded(track.kind as 'audio' | 'video');
      };
    });
  }

  private createPeer() {
    this.peer = new RTCPeerConnection({ iceServers: this.iceServers });
    this.peer.onicecandidate = (event) => {
      if (event.candidate && !this.disposed) this.callbacks.onIceCandidate(event.candidate.toJSON());
    };
    this.peer.ontrack = (event) => {
      if (this.disposed) return;
      const stream = event.streams[0];
      if (stream) {
        this.remoteStream = stream;
      } else if (!this.remoteStream.getTracks().some((track) => track.id === event.track.id)) {
        this.remoteStream.addTrack(event.track);
      }
      this.callbacks.onRemoteStream(this.remoteStream);
    };
    this.peer.onconnectionstatechange = () => {
      if (this.peer && !this.disposed) this.callbacks.onConnectionState(this.peer.connectionState);
    };
  }

  private addLocalTracks() {
    this.localStream!.getTracks().forEach((track) => this.peer!.addTrack(track, this.localStream!));
  }

  private async flushIce() {
    if (!this.peer?.remoteDescription) return;
    const queued = this.pendingIce.splice(0);
    for (const candidate of queued) await this.peer.addIceCandidate(candidate);
  }
}

export function mediaErrorMessage(error: unknown, kind: CallKind) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
      return `${kind === 'video' ? 'Camera and microphone' : 'Microphone'} permission was denied. Allow access in browser settings and try again.`;
    }
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') {
      return `No ${kind === 'video' ? 'camera or microphone' : 'microphone'} is available on this device.`;
    }
    if (error.name === 'NotReadableError' || error.name === 'TrackStartError') {
      return 'Your media device is already in use or could not be started.';
    }
  }
  return error instanceof Error ? error.message : 'The call could not access your media devices.';
}
