import { FileText, Image as ImageIcon, LoaderCircle, Mic, RotateCcw, Send, Square, Trash2, Video, X } from 'lucide-react';
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { Button } from '../../components/ui/button';
import { cn } from '../../lib/utils';
import { websocketManager } from '../../services/websocket-manager';
import { useVoiceRecorder } from './use-voice-recorder';

export const ALLOWED_MEDIA = ['image/jpeg','image/png','image/gif','image/webp','video/mp4','video/webm','video/quicktime','application/pdf','text/plain','application/zip','application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
export const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

export interface PendingMedia { id:string; file:File; status:'pending'|'uploading'|'complete'|'failed'; progress:number; phase?:string; error?:string }

export function validateFiles(files: File[]) {
  const accepted: PendingMedia[]=[]; const errors:string[]=[];
  for(const file of files.slice(0,4)){
    if(!ALLOWED_MEDIA.includes(file.type)) errors.push(`${file.name}: unsupported file type`);
    else if(!file.size) errors.push(`${file.name}: file is empty`);
    else if(file.size>MAX_MEDIA_BYTES) errors.push(`${file.name}: maximum size is 25 MB`);
    else accepted.push({id:crypto.randomUUID(),file,status:'pending',progress:0});
  }
  if(files.length>4)errors.push('Select no more than four files at a time.');
  return{accepted,errors};
}

export function MediaQueue({conversationId,items,onChange}:{conversationId:string;items:PendingMedia[];onChange:Dispatch<SetStateAction<PendingMedia[]>>}){
  const update=(id:string,patch:Partial<PendingMedia>)=>onChange(current=>current.map(item=>item.id===id?{...item,...patch}:item));
  const uploadAll=async()=>{for(const item of items){if(item.status==='complete')continue;update(item.id,{status:'uploading',progress:0,error:undefined});try{await websocketManager.uploadFile(conversationId,item.file,{transferId:item.id,onProgress:(progress,phase)=>update(item.id,{progress,phase})});onChange(current=>current.filter(entry=>entry.id!==item.id));}catch(error){update(item.id,{status:'failed',error:error instanceof Error?error.message:'Upload failed'});}}};
  const uploading=items.some(item=>item.status==='uploading');
  return <section aria-label="Selected attachments" className="mb-3 rounded-2xl border border-[var(--border)] bg-[var(--panel-2)] p-3"><div className="flex gap-3 overflow-x-auto pb-1">{items.map(item=><MediaPreview key={item.id} item={item} onRemove={()=>{if(item.status==='uploading')websocketManager.cancelUpload(item.id);onChange(current=>current.filter(entry=>entry.id!==item.id));}}/>)}</div><div className="mt-3 flex items-center justify-between gap-3"><p className="text-[11px] muted">Transferred privately through Sokvia’s socket server.</p><Button className="shrink-0" disabled={uploading||items.every(item=>item.status==='complete')} onClick={()=>void uploadAll()}>{uploading?<LoaderCircle className="size-4 animate-spin"/>:<Send className="size-4"/>}{items.some(item=>item.status==='failed')?'Retry':'Send files'}</Button></div></section>;
}

function MediaPreview({item,onRemove}:{item:PendingMedia;onRemove:()=>void}){
  const previewable=item.file.type.startsWith('image/')||item.file.type.startsWith('video/')?item.file:null;
  const url=useObjectUrl(previewable);
  const Icon=item.file.type.startsWith('image/')?ImageIcon:item.file.type.startsWith('video/')?Video:FileText;
  return <article className="relative w-40 shrink-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)]"><div className="grid h-24 place-items-center overflow-hidden bg-[var(--chat-bg)]">{url&&item.file.type.startsWith('image/')?<img src={url} alt="" className="size-full object-cover"/>:url&&item.file.type.startsWith('video/')?<video src={url} className="size-full object-cover" muted/>:<Icon className="size-8 text-[var(--brand)]"/>}</div><div className="p-2"><p className="truncate text-[11px] font-semibold">{item.file.name}</p><p className={cn('mt-1 text-[10px] muted',item.status==='failed'&&'text-[var(--danger)]')}>{item.status==='uploading'?(item.phase==='storing'?'Securing media…':`${Math.round(item.progress)}%`):item.status==='failed'?(item.error||'Failed'):formatBytes(item.file.size)}</p>{item.status==='uploading'&&<div className="mt-2 h-1 overflow-hidden rounded-full bg-[var(--panel-soft)]"><div className="h-full bg-[var(--brand)] transition-[width]" style={{width:`${item.progress}%`}}/></div>}</div><button onClick={onRemove} aria-label={`Remove ${item.file.name}`} className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-full bg-black/65 text-white"><X className="size-4"/></button></article>;
}

export function VoiceNoteComposer({conversationId,onClose}:{conversationId:string;onClose:()=>void}){
  const recording=useVoiceRecorder();const[uploading,setUploading]=useState(false);const[progress,setProgress]=useState(0);const[uploadError,setUploadError]=useState('');
  const previewUrl=useObjectUrl(recording.blob);
  useEffect(()=>{if(recording.state==='idle')void recording.start()},[]); // eslint-disable-line react-hooks/exhaustive-deps
  const send=async()=>{if(!recording.blob)return;setUploading(true);setUploadError('');const extension=recording.blob.type.includes('ogg')?'ogg':recording.blob.type.includes('mp4')?'m4a':'webm';const file=new File([recording.blob],`voice-${Date.now()}.${extension}`,{type:recording.blob.type});try{await websocketManager.uploadFile(conversationId,file,{duration:recording.seconds,onProgress:setProgress});recording.cancel();onClose();}catch(error){setUploadError(error instanceof Error?error.message:'Voice message failed')}finally{setUploading(false)}};
  return <section className="mb-3 rounded-2xl border border-[var(--border)] bg-[var(--panel-2)] p-4" aria-label="Voice message recorder"><div className="flex flex-wrap items-center gap-3"><span className={cn('grid size-10 place-items-center rounded-full',recording.state==='recording'?'animate-pulse bg-[var(--danger)] text-white':'bg-[var(--panel-soft)] text-[var(--brand)]')}><Mic className="size-5"/></span><div className="min-w-32 flex-1"><p className="text-sm font-semibold">{recording.state==='recording'?'Recording voice message':recording.state==='preview'?'Preview voice message':'Microphone unavailable'}</p><p className="text-xs muted">{formatDuration(recording.seconds)}{uploading?` · Uploading ${Math.round(progress)}%`:''}</p></div>{recording.state==='recording'&&<Button onClick={recording.stop}><Square className="size-4"/>Stop</Button>}{recording.state==='preview'&&<>{previewUrl&&<audio src={previewUrl} controls preload="metadata" className="h-9 max-w-56"/>}<Button variant="ghost" className="size-10 p-0" onClick={recording.cancel} aria-label="Delete recording"><Trash2 className="size-4"/></Button><Button loading={uploading} onClick={()=>void send()}><Send className="size-4"/>Send</Button></>}{recording.state==='error'&&<Button variant="secondary" onClick={()=>void recording.start()}><RotateCcw className="size-4"/>Try again</Button>}<Button variant="ghost" className="size-10 p-0" onClick={()=>{recording.cancel();onClose()}} aria-label="Close voice recorder"><X className="size-4"/></Button></div>{(recording.error||uploadError)&&<p role="alert" className="mt-3 text-xs text-[var(--danger)]">{recording.error||uploadError}</p>}</section>;
}

export function formatBytes(value:number){if(value<1024)return`${value} B`;if(value<1024**2)return`${(value/1024).toFixed(1)} KB`;return`${(value/1024**2).toFixed(1)} MB`}
export function formatDuration(seconds:number){return`${Math.floor(seconds/60)}:${String(Math.floor(seconds%60)).padStart(2,'0')}`}

function useObjectUrl(source: Blob | null) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!source) {
      setUrl('');
      return;
    }
    const nextUrl = URL.createObjectURL(source);
    setUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [source]);
  return url;
}
