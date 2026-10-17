import { AtSign, Camera, CheckCircle2, LogOut, Mail, Save, Settings, ShieldCheck, UserRound } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AppSection } from '../../components/layout/app-section';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { initials } from '../../lib/utils';
import { toApiProblem } from '../../services/api';
import { authService, mediaService, userService } from '../../services/endpoints';
import { websocketManager } from '../../services/websocket-manager';
import { useAuthStore } from '../../stores/auth-store';
import { useChatStore } from '../../stores/chat-store';
import { ImageCropper, validateAvatarFile } from '../../components/shared/image-cropper';

export function ProfilePage(){
  const user=useAuthStore(state=>state.user)!;
  const updateUser=useAuthStore(state=>state.updateUser);
  const clearSession=useAuthStore(state=>state.clearSession);
  const reset=useChatStore(state=>state.reset);
  const [displayName,setDisplayName]=useState(user.displayName);
  const [avatar,setAvatar]=useState<File|null>(null);
  const [cropSource,setCropSource]=useState<File|null>(null);
  const [preview,setPreview]=useState('');
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [saved,setSaved]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const navigate=useNavigate();
  useEffect(()=>{if(!avatar){setPreview('');return}const url=URL.createObjectURL(avatar);setPreview(url);return()=>URL.revokeObjectURL(url)},[avatar]);
  const choose=(file?:File)=>{setError('');if(!file)return;const problem=validateAvatarFile(file);if(problem){setError(problem);return}setCropSource(file)};
  const saveProfile=async()=>{
    const name=displayName.trim().replace(/\s+/g,' ');
    if(name.length<2){setError('Display name must contain at least two characters.');return}
    setSaving(true);setError('');setSaved(false);
    try{
      let next=user;
      if(name!==user.displayName){next=await userService.updateProfile(name);updateUser(next)}
      if(avatar){const uploaded=await mediaService.uploadProfile(avatar);next={...next,avatarUrl:uploaded.url};updateUser(next);setAvatar(null)}
      setDisplayName(next.displayName);setSaved(true);window.setTimeout(()=>setSaved(false),2500);
    }catch(reason){setError(toApiProblem(reason).message)}finally{setSaving(false)}
  };
  const logout=async()=>{try{await authService.logout()}finally{websocketManager.disconnect();reset();clearSession();navigate('/login',{replace:true})}};
  return <><AppSection eyebrow="Your identity" title="Profile" detail="Put a face and a name to your conversations." icon={UserRound} action={<Link to="/app/settings"><Button variant="secondary"><Settings className="size-4"/>Settings</Button></Link>}>
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(280px,.75fr)]">
      <section className="rounded-[28px] border border-[var(--border)] bg-[var(--panel)] p-5 sm:p-7">
        <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
          <div className="relative shrink-0"><span className="grid size-28 place-items-center overflow-hidden rounded-[34px] bg-[linear-gradient(145deg,var(--brand),var(--violet))] text-3xl font-black text-slate-950 shadow-[0_20px_50px_rgba(84,227,207,.2)]">{preview||user.avatarUrl?<img src={preview||user.avatarUrl} alt={`${user.displayName} avatar`} className="size-full object-cover"/>:initials(user.displayName)}</span><button onClick={()=>input.current?.click()} className="absolute -bottom-2 -right-2 grid size-10 place-items-center rounded-2xl border-4 border-[var(--panel)] bg-[var(--text)] text-[var(--bg)] shadow-lg" aria-label="Choose profile picture"><Camera className="size-4"/></button><input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={event=>{choose(event.target.files?.[0]);event.target.value=''}}/></div>
          <div className="w-full min-w-0 flex-1"><h2 className="text-xl font-bold">Make it yours</h2><p className="mt-1 text-sm muted">JPG, PNG, or WebP. Crop output is optimized to 512 × 512.</p><div className="mt-5"><Input label="Display name" value={displayName} maxLength={60} onChange={event=>setDisplayName(event.target.value)} hint="This is how other people see you."/></div>{avatar&&<p className="mt-3 text-xs font-semibold text-[var(--brand)]">Your cropped photo is ready to upload.</p>}</div>
        </div>
        {error&&<p role="alert" className="mt-5 rounded-xl bg-[color-mix(in_srgb,var(--danger)_12%,transparent)] p-3 text-sm text-[var(--danger)]">{error}</p>}
        {saved&&<p role="status" className="mt-5 flex items-center gap-2 rounded-xl bg-[color-mix(in_srgb,var(--brand)_12%,transparent)] p-3 text-sm font-semibold text-[var(--brand)]"><CheckCircle2 className="size-4"/>Your profile is up to date.</p>}
        <div className="mt-6 flex flex-wrap gap-3"><Button loading={saving} onClick={()=>void saveProfile()}><Save className="size-4"/>Save profile</Button>{avatar&&<Button variant="ghost" onClick={()=>setAvatar(null)}>Cancel picture</Button>}</div>
      </section>
      <aside className="space-y-4">
        <section className="rounded-[28px] border border-[var(--border)] bg-[var(--panel)] p-5"><h2 className="text-sm font-bold">Account details</h2><Detail icon={AtSign} label="Username" value={`@${user.username}`}/><Detail icon={Mail} label="Email" value={user.email}/><Detail icon={ShieldCheck} label="Role" value={user.role}/></section>
        <section className="rounded-[28px] border border-[color-mix(in_srgb,var(--danger)_20%,var(--border))] bg-[var(--panel)] p-5"><h2 className="text-sm font-bold">Session</h2><p className="mt-2 text-xs leading-5 muted">Sign out securely on this device. Your other sessions remain unchanged.</p><Button variant="danger" className="mt-4 w-full" onClick={()=>void logout()}><LogOut className="size-4"/>Log out</Button></section>
      </aside>
    </div>
  </AppSection>{cropSource&&<ImageCropper file={cropSource} onCancel={()=>setCropSource(null)} onConfirm={file=>{setAvatar(file);setCropSource(null)}}/>}</>;
}

function Detail({icon:Icon,label,value}:{icon:typeof AtSign;label:string;value:string}){return <div className="mt-4 flex items-center gap-3"><span className="grid size-9 place-items-center rounded-xl bg-[var(--panel-2)] text-[var(--brand)]"><Icon className="size-4"/></span><div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[.14em] muted">{label}</p><p className="truncate text-sm font-semibold capitalize">{value}</p></div></div>}
