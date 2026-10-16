import { websocketManager } from '../../services/websocket-manager';

export type CallKind='audio'|'video';
export class WebRtcCall {
  private peer:RTCPeerConnection|null=null; private localStream:MediaStream|null=null;
  constructor(private readonly callId:string,private readonly onRemoteStream:(stream:MediaStream)=>void){}
  async start(kind:CallKind,targetUserId:string){
    this.localStream=await navigator.mediaDevices.getUserMedia({audio:true,video:kind==='video'});
    this.createPeer(); this.localStream.getTracks().forEach(track=>this.peer!.addTrack(track,this.localStream!));
    const offer=await this.peer!.createOffer();await this.peer!.setLocalDescription(offer);
    if(!websocketManager.send('call.offer',{callId:this.callId,targetUserId,kind,sdp:offer}))throw new Error('Signaling connection is unavailable.');
    return this.localStream;
  }
  async acceptOffer(sdp:RTCSessionDescriptionInit,kind:CallKind,callerId:string){this.localStream=await navigator.mediaDevices.getUserMedia({audio:true,video:kind==='video'});this.createPeer();this.localStream.getTracks().forEach(t=>this.peer!.addTrack(t,this.localStream!));await this.peer!.setRemoteDescription(sdp);const answer=await this.peer!.createAnswer();await this.peer!.setLocalDescription(answer);websocketManager.send('call.answer',{callId:this.callId,targetUserId:callerId,sdp:answer});return this.localStream;}
  async acceptAnswer(sdp:RTCSessionDescriptionInit){await this.peer?.setRemoteDescription(sdp)}
  async addIce(candidate:RTCIceCandidateInit){await this.peer?.addIceCandidate(candidate)}
  setMuted(muted:boolean){this.localStream?.getAudioTracks().forEach(t=>{t.enabled=!muted})}
  setCamera(enabled:boolean){this.localStream?.getVideoTracks().forEach(t=>{t.enabled=enabled})}
  end(){this.localStream?.getTracks().forEach(t=>t.stop());this.peer?.close();this.peer=null;this.localStream=null;websocketManager.send('call.end',{callId:this.callId})}
  private createPeer(){this.peer=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});this.peer.ontrack=e=>this.onRemoteStream(e.streams[0]);this.peer.onicecandidate=e=>{if(e.candidate)websocketManager.send('call.ice',{callId:this.callId,candidate:e.candidate.toJSON()})}}
}
