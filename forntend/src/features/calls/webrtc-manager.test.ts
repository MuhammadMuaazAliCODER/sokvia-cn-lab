import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mediaErrorMessage, WebRtcCall } from './webrtc-manager';

class FakeTrack {
  enabled = true;
  stopped = false;
  kind: string;
  id = crypto.randomUUID();
  constructor(kind: string) { this.kind = kind; }
  stop() { this.stopped = true; }
  getSettings() { return { facingMode: 'user', deviceId: 'camera-a' }; }
}

class FakeStream {
  tracks: FakeTrack[];
  constructor(tracks: FakeTrack[] = []) { this.tracks = tracks; }
  getTracks() { return this.tracks; }
  getAudioTracks() { return this.tracks.filter((track) => track.kind === 'audio'); }
  getVideoTracks() { return this.tracks.filter((track) => track.kind === 'video'); }
  addTrack(track: FakeTrack) { this.tracks.push(track); }
  removeTrack(track: FakeTrack) { this.tracks = this.tracks.filter((item) => item !== track); }
}

class FakePeer {
  static instances: FakePeer[] = [];
  localDescription: RTCSessionDescription | null = null;
  remoteDescription: RTCSessionDescription | null = null;
  connectionState: RTCPeerConnectionState = 'new';
  onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
  ontrack: ((event: RTCTrackEvent) => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  addedIce: RTCIceCandidateInit[] = [];
  closed = false;
  senders: Array<{ track: FakeTrack; replaceTrack: (track: FakeTrack) => Promise<void> }> = [];
  constructor() { FakePeer.instances.push(this); }
  addTrack(track: FakeTrack) { const sender = { track, replaceTrack: async (next: FakeTrack) => { sender.track = next; } }; this.senders.push(sender); return sender; }
  getSenders() { return this.senders; }
  async createOffer() { return { type: 'offer' as RTCSdpType, sdp: 'v=0\r\n' }; }
  async createAnswer() { return { type: 'answer' as RTCSdpType, sdp: 'v=0\r\n' }; }
  async setLocalDescription(value: RTCSessionDescriptionInit) { this.localDescription = { ...value, toJSON: () => value } as RTCSessionDescription; }
  async setRemoteDescription(value: RTCSessionDescriptionInit) { this.remoteDescription = { ...value, toJSON: () => value } as RTCSessionDescription; }
  async addIceCandidate(value: RTCIceCandidateInit) { this.addedIce.push(value); }
  close() { this.closed = true; this.connectionState = 'closed'; }
}

describe('WebRtcCall', () => {
  let tracks: FakeTrack[];
  beforeEach(() => {
    tracks = [new FakeTrack('audio'), new FakeTrack('video')];
    FakePeer.instances = [];
    vi.stubGlobal('MediaStream', FakeStream);
    vi.stubGlobal('RTCPeerConnection', FakePeer);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue(new FakeStream(tracks)) },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('creates a real peer offer and releases every media resource', async () => {
    const call = new WebRtcCall([{ urls: 'stun:example.test' }], {
      onIceCandidate: vi.fn(), onRemoteStream: vi.fn(), onConnectionState: vi.fn(), onLocalTrackEnded: vi.fn(),
    });
    const result = await call.createOffer('video');
    expect(result.offer.type).toBe('offer');
    expect(FakePeer.instances[0].senders).toHaveLength(2);
    call.setMuted(true);
    call.setCamera(false);
    expect(tracks.every((track) => !track.enabled)).toBe(true);
    call.dispose();
    expect(tracks.every((track) => track.stopped)).toBe(true);
    expect(FakePeer.instances[0].closed).toBe(true);
  });

  it('buffers remote ICE until the offer is installed', async () => {
    const call = new WebRtcCall([], {
      onIceCandidate: vi.fn(), onRemoteStream: vi.fn(), onConnectionState: vi.fn(), onLocalTrackEnded: vi.fn(),
    });
    const candidate = { candidate: 'candidate:test' };
    await call.addIce(candidate);
    await call.createAnswer('audio', { type: 'offer', sdp: 'v=0\r\n' });
    expect(FakePeer.instances[0].addedIce).toEqual([candidate]);
    call.dispose();
  });

  it('returns a friendly permission error', () => {
    expect(mediaErrorMessage(new DOMException('denied', 'NotAllowedError'), 'audio')).toContain('permission was denied');
  });
});
