import { Crop, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Button } from '../ui/button';

const VIEWPORT = 320;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function validateAvatarFile(file: File): string | null {
  if (!ALLOWED.has(file.type)) return 'Choose a JPG, PNG, or WebP image.';
  if (file.size > 10 * 1024 * 1024) return 'Images must be 10 MB or smaller.';
  if (!file.size) return 'The selected image is empty.';
  return null;
}

export async function cropAvatar(
  image: HTMLImageElement, zoom: number, offset: { x: number; y: number }, outputSize = 512,
): Promise<File> {
  const baseScale = Math.max(VIEWPORT / image.naturalWidth, VIEWPORT / image.naturalHeight);
  const scale = baseScale * zoom;
  const sourceSize = VIEWPORT / scale;
  const sourceX = Math.max(0, Math.min(image.naturalWidth - sourceSize, (image.naturalWidth - sourceSize) / 2 - offset.x / scale));
  const sourceY = Math.max(0, Math.min(image.naturalHeight - sourceSize, (image.naturalHeight - sourceSize) / 2 - offset.y / scale));
  const canvas = document.createElement('canvas');
  canvas.width = outputSize; canvas.height = outputSize;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Image processing is unavailable in this browser.');
  context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, outputSize, outputSize);
  const type = image.src.startsWith('data:image/png') ? 'image/png' : 'image/webp';
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, .88));
  if (!blob) throw new Error('The cropped image could not be created.');
  return new File([blob], `sokvia-avatar.${type === 'image/png' ? 'png' : 'webp'}`, { type });
}

export function ImageCropper({ file, onCancel, onConfirm, outputSize = 512 }:{
  file: File; onCancel: () => void; onConfirm: (file: File) => void; outputSize?: number;
}) {
  const [url, setUrl] = useState('');
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [drag, setDrag] = useState<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const next = URL.createObjectURL(file); setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  useEffect(() => {
    dialog.current?.focus();
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onCancel(); };
    window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close);
  }, [busy, onCancel]);
  const constrained = (next: { x: number; y: number }, nextZoom = zoom) => {
    if (!image) return next;
    const base = Math.max(VIEWPORT / image.naturalWidth, VIEWPORT / image.naturalHeight);
    const maxX = Math.max(0, (image.naturalWidth * base * nextZoom - VIEWPORT) / 2);
    const maxY = Math.max(0, (image.naturalHeight * base * nextZoom - VIEWPORT) / 2);
    return { x: Math.max(-maxX, Math.min(maxX, next.x)), y: Math.max(-maxY, Math.min(maxY, next.y)) };
  };
  const move = (event: ReactPointerEvent) => {
    if (!drag) return;
    setOffset(constrained({ x: drag.ox + event.clientX - drag.x, y: drag.oy + event.clientY - drag.y }));
  };
  const confirm = async () => {
    if (!image) return;
    setBusy(true); setError('');
    try { onConfirm(await cropAvatar(image, zoom, offset, outputSize)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Image processing failed.'); setBusy(false); }
  };
  const base = image ? Math.max(VIEWPORT / image.naturalWidth, VIEWPORT / image.naturalHeight) : 1;
  return <div className="fixed inset-0 z-[100] grid place-items-end bg-slate-950/80 backdrop-blur-sm sm:place-items-center sm:p-5">
    <section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="crop-title" className="w-full rounded-t-[28px] border border-[var(--border)] bg-[var(--panel)] p-5 shadow-2xl sm:max-w-lg sm:rounded-[28px] sm:p-6">
      <header className="flex items-start justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[.2em] text-[var(--brand)]">Photo studio</p><h2 id="crop-title" className="mt-1 text-xl font-bold">Choose what people see</h2><p className="mt-1 text-sm muted">Drag to position your photo, then zoom for the perfect frame.</p></div><Button variant="ghost" className="size-10 p-0" onClick={onCancel} disabled={busy} aria-label="Cancel cropping"><X className="size-5"/></Button></header>
      <div className="mx-auto mt-6 size-80 max-w-full overflow-hidden rounded-full bg-slate-950 shadow-[0_0_0_6px_var(--panel-2),0_20px_55px_rgba(0,0,0,.35)] touch-none" onPointerDown={event=>{event.currentTarget.setPointerCapture(event.pointerId);setDrag({x:event.clientX,y:event.clientY,ox:offset.x,oy:offset.y})}} onPointerMove={move} onPointerUp={()=>setDrag(null)} onPointerCancel={()=>setDrag(null)} aria-label="Image crop area">
        {url&&<img src={url} alt="Crop preview" draggable={false} onLoad={event=>setImage(event.currentTarget)} className="relative left-1/2 top-1/2 max-w-none select-none" style={{width:image?image.naturalWidth*base:VIEWPORT,height:image?image.naturalHeight*base:VIEWPORT,transform:`translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) scale(${zoom})`}}/>}
      </div>
      <label className="mt-7 grid gap-2 text-sm font-semibold" htmlFor="avatar-zoom"><span className="flex justify-between"><span>Zoom</span><span className="muted">{Math.round(zoom*100)}%</span></span><input id="avatar-zoom" type="range" min="1" max="3" step="0.01" value={zoom} onChange={event=>{const next=Number(event.target.value);setZoom(next);setOffset(current=>constrained(current,next))}} className="accent-[var(--brand)]"/></label>
      {error&&<p className="mt-4 rounded-xl bg-[color-mix(in_srgb,var(--danger)_12%,transparent)] p-3 text-sm text-[var(--danger)]" role="alert">{error}</p>}
      <footer className="mt-6 flex flex-wrap justify-between gap-3"><Button variant="ghost" onClick={()=>{setZoom(1);setOffset({x:0,y:0})}} disabled={busy}><RotateCcw className="size-4"/>Reset</Button><div className="flex gap-2"><Button variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button><Button loading={busy} onClick={()=>void confirm()} disabled={!image}><Crop className="size-4"/>Use this photo</Button></div></footer>
    </section>
  </div>;
}
