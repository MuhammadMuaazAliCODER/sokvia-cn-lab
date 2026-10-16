import { useCallback, useEffect, useRef, useState } from 'react';

export type RecorderState = 'idle' | 'recording' | 'preview' | 'error';

function preferredMimeType() {
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
    .find((type) => MediaRecorder.isTypeSupported(type));
}

export function useVoiceRecorder() {
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const chunks = useRef<Blob[]>([]);
  const cancelled = useRef(false);
  const [state, setState] = useState<RecorderState>('idle');
  const [seconds, setSeconds] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState('');

  const stopTracks = useCallback(() => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }, []);

  const start = useCallback(async () => {
    try {
      setError('');
      setBlob(null);
      cancelled.current = false;
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks.current = [];
      const mimeType = preferredMimeType();
      const next = new MediaRecorder(stream.current, mimeType ? { mimeType } : undefined);
      recorder.current = next;
      next.ondataavailable = (event) => { if (event.data.size) chunks.current.push(event.data); };
      next.onstop = () => {
        window.clearInterval(timer.current);
        stopTracks();
        if (cancelled.current) return;
        const recording = new Blob(chunks.current, { type: next.mimeType.split(';')[0] });
        if (!recording.size) {
          setError('No audio was captured. Check your microphone and try again.');
          setState('error');
          return;
        }
        setBlob(recording);
        setState('preview');
      };
      next.start(250);
      setSeconds(0);
      timer.current = window.setInterval(() => setSeconds((value) => value + 1), 1_000);
      setState('recording');
    } catch {
      stopTracks();
      setError('Microphone access was denied. Allow it in browser settings to record a voice note.');
      setState('error');
    }
  }, [stopTracks]);

  const stop = useCallback(() => {
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  const cancel = useCallback(() => {
    cancelled.current = true;
    window.clearInterval(timer.current);
    if (recorder.current?.state === 'recording') recorder.current.stop();
    recorder.current = null;
    stopTracks();
    chunks.current = [];
    setBlob(null);
    setSeconds(0);
    setError('');
    setState('idle');
  }, [stopTracks]);

  useEffect(() => () => {
    cancelled.current = true;
    window.clearInterval(timer.current);
    if (recorder.current?.state === 'recording') recorder.current.stop();
    stopTracks();
  }, [stopTracks]);

  return { state, seconds, blob, error, start, stop, cancel };
}
