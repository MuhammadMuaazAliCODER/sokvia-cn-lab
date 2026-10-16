import { Camera, CameraOff, Check, Mic, MicOff, Phone, PhoneOff, RefreshCw, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/button';
import { initials } from '../../lib/utils';
import { useCallStore } from '../../stores/call-store';
import type { ActiveCall } from '../../stores/call-store';
import { callController } from './call-controller';

export function CallLayer() {
  const call = useCallStore((state) => state.active);
  useEffect(() => callController.mount(), []);
  return call ? <CallOverlay key={call.callId} call={call}/> : null;
}

function CallOverlay({call}:{call:ActiveCall}) {
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const localVideo = useRef<HTMLVideoElement>(null);
  const remoteAudio = useRef<HTMLAudioElement>(null);
  const [duration, setDuration] = useState('00:00');
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [deviceError, setDeviceError] = useState('');

  useEffect(() => {
    if (remoteVideo.current) remoteVideo.current.srcObject = call.remoteStream || null;
    if (remoteAudio.current) remoteAudio.current.srcObject = call.remoteStream || null;
  }, [call.remoteStream]);
  useEffect(() => {
    if (localVideo.current) localVideo.current.srcObject = call.localStream || null;
  }, [call.localStream]);
  useEffect(() => {
    if (!call.startedAt || call.status !== 'connected') return;
    const update = () => {
      const seconds = Math.max(0, Math.floor((Date.now() - call.startedAt!) / 1000));
      setDuration(`${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`);
    };
    update();
    const timer = window.setInterval(update, 1_000);
    return () => window.clearInterval(timer);
  }, [call.startedAt, call.status]);
  useEffect(() => {
    if (!call.localStream) return;
    void navigator.mediaDevices.enumerateDevices().then((devices) => {
      setOutputs(devices.filter((device) => device.kind === 'audiooutput'));
      setCameras(devices.filter((device) => device.kind === 'videoinput'));
    }).catch(() => undefined);
  }, [call.localStream]);
  useEffect(() => {
    if (call.direction !== 'incoming' || call.status !== 'ringing') return;
    let context: AudioContext | undefined;
    let timer: number | undefined;
    try {
      context = new AudioContext();
      const ring = () => {
        if (!context) return;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = 620;
        gain.gain.setValueAtTime(0.0001, context.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.08, context.currentTime + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.35);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start();
        oscillator.stop(context.currentTime + 0.4);
      };
      ring();
      timer = window.setInterval(ring, 1_400);
    } catch { /* Browsers may require a user gesture for sound. */ }
    return () => { window.clearInterval(timer); void context?.close(); };
  }, [call.direction, call.status]);

  const setOutput = async (deviceId: string) => {
    const element = remoteAudio.current || remoteVideo.current;
    const sink = element as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
    if (!sink?.setSinkId) {
      setDeviceError('Audio output selection is not supported by this browser.');
      return;
    }
    try { await sink.setSinkId(deviceId); setDeviceError(''); }
    catch { setDeviceError('The selected audio output could not be used.'); }
  };
  const switchCamera = async () => {
    try {
      const current = call.localStream?.getVideoTracks()[0]?.getSettings().deviceId;
      const next = cameras.find((camera) => camera.deviceId !== current);
      await callController.switchCamera(next?.deviceId);
      setDeviceError('');
    } catch (error) {
      setDeviceError(error instanceof Error ? error.message : 'The camera could not be switched.');
    }
  };

  const status = call.status === 'outgoing' ? 'Starting call…'
    : call.status === 'ringing' ? (call.direction === 'incoming' ? `Incoming ${call.kind} call` : 'Ringing…')
      : call.status === 'connecting' ? 'Connecting securely…'
        : call.status === 'connected' ? duration
          : outcomeLabel(call.outcome);
  const isIncoming = call.direction === 'incoming' && call.status === 'ringing';
  const active = call.status === 'connecting' || call.status === 'connected';

  return <section className="fixed inset-0 z-[100] grid place-items-center bg-[#07101b]/90 p-3 text-white backdrop-blur-xl sm:p-6" role="dialog" aria-modal="true" aria-label={`${call.kind} call with ${call.participantName}`}>
    <div className="relative flex h-full max-h-[900px] w-full max-w-5xl flex-col overflow-hidden rounded-[28px] border border-white/10 bg-[#101724] shadow-2xl sm:h-[min(780px,92dvh)]">
      {call.kind === 'video' && active ? <>
        <video ref={remoteVideo} autoPlay muted playsInline className="absolute inset-0 size-full bg-black object-cover" aria-label={`${call.participantName} video`}/>
        {!call.remoteStream && <div className="absolute inset-0 grid place-items-center"><Participant name={call.participantName}/></div>}
        <video ref={localVideo} autoPlay muted playsInline className="absolute right-4 top-4 z-10 aspect-video w-32 rounded-2xl border border-white/20 bg-black object-cover shadow-xl scale-x-[-1] sm:right-6 sm:top-6 sm:w-52" aria-label="Your video"/>
      </> : <div className="absolute inset-0 overflow-hidden"><div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(84,227,207,.14),transparent_35%),radial-gradient(circle_at_15%_80%,rgba(157,140,255,.12),transparent_30%)]"/><div className="relative grid h-full place-items-center"><Participant name={call.participantName}/></div></div>}
      <div className="relative z-20 flex items-center justify-between p-5 sm:p-7"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-[#54e3cf]">Sokvia {call.kind} call</p><p className="mt-1 text-sm text-white/65" role="status" aria-live="polite">{status}</p></div>{call.status === 'ended'&&<Button variant="ghost" className="size-10 rounded-full p-0 text-white" onClick={()=>useCallStore.getState().clear()} aria-label="Close call"><X/></Button>}</div>
      <div className="relative z-20 mt-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-7"><div className="mx-auto max-w-xl rounded-[24px] border border-white/10 bg-black/35 p-3 shadow-xl backdrop-blur-xl">
        {(call.error||deviceError)&&<p className="mb-3 rounded-xl bg-red-500/15 px-3 py-2 text-center text-xs text-red-200" role="alert">{call.error||deviceError}</p>}
        {isIncoming?<div className="flex items-center justify-center gap-5"><Control label="Decline" danger onClick={()=>callController.reject()}><PhoneOff/></Control><Control label={call.error?'Retry accept':'Accept'} accept onClick={()=>void callController.accept()}><Phone/></Control></div>:call.status==='ended'?<div className="flex items-center justify-center gap-2 py-2 text-sm text-white/75"><Check className="size-4 text-[#54e3cf]"/>{outcomeLabel(call.outcome)}</div>:<div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
          {active&&<><Control label={call.muted?'Unmute':'Mute'} active={call.muted} onClick={()=>callController.toggleMute()}>{call.muted?<MicOff/>:<Mic/>}</Control>{call.kind==='video'&&<><Control label={call.cameraEnabled?'Turn camera off':'Turn camera on'} active={!call.cameraEnabled} onClick={()=>callController.toggleCamera()}>{call.cameraEnabled?<Camera/>:<CameraOff/>}</Control><Control label="Switch camera" disabled={cameras.length<2} onClick={()=>void switchCamera()}><RefreshCw/></Control></>}</>}
          {outputs.length>1&&active&&<label className="grid size-12 place-items-center rounded-full bg-white/10" title="Audio output"><Volume2 className="size-5"/><select aria-label="Audio output" className="absolute size-12 cursor-pointer opacity-0" onChange={(event)=>void setOutput(event.target.value)}>{outputs.map((device,index)=><option key={device.deviceId} value={device.deviceId}>{device.label||`Speaker ${index+1}`}</option>)}</select></label>}
          <Control label={call.status==='ringing'?'Cancel call':'End call'} danger onClick={()=>callController.end()}><PhoneOff/></Control>
        </div>}
      </div></div>
      <audio ref={remoteAudio} autoPlay className="hidden"/>
    </div>
  </section>;
}

function Participant({name}:{name:string}) {
  return <div className="text-center"><div className="mx-auto grid size-28 place-items-center rounded-[38px] bg-gradient-to-br from-[#54e3cf] to-[#9d8cff] text-3xl font-black text-[#07101b] shadow-[0_0_80px_rgba(84,227,207,.18)] sm:size-36 sm:text-4xl">{initials(name)}</div><h2 className="mt-6 text-2xl font-bold sm:text-3xl">{name}</h2></div>;
}

function Control({label,children,onClick,danger,accept,active,disabled}:{label:string;children:ReactNode;onClick:()=>void;danger?:boolean;accept?:boolean;active?:boolean;disabled?:boolean}) {
  return <button onClick={onClick} disabled={disabled} aria-label={label} title={label} className={`grid size-12 place-items-center rounded-full transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#54e3cf] disabled:opacity-35 sm:size-14 [&_svg]:size-5 ${danger?'bg-red-500 text-white hover:bg-red-400':accept?'bg-[#54e3cf] text-[#07101b] hover:brightness-110':active?'bg-white text-[#07101b]':'bg-white/10 text-white hover:bg-white/20'}`}>{children}</button>;
}

function outcomeLabel(outcome?:string) {
  const labels:Record<string,string>={declined:'Call declined',missed:'No answer',cancelled:'Call cancelled',failed:'Call failed',disconnected:'Call disconnected','answered elsewhere':'Answered on another device',ended:'Call ended'};
  return labels[outcome||'']||'Call ended';
}
