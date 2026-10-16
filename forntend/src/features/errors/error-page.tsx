import { ArrowLeft, CloudOff, LockKeyhole, ShieldX } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Brand } from '../../components/common/brand';
import { Button } from '../../components/ui/button';

const content={
  '404':{icon:CloudOff,title:'This page drifted away',detail:'The page you were looking for does not exist or has moved.'},
  unauthorized:{icon:LockKeyhole,title:'Sign in required',detail:'Please sign in to continue to this part of Sokvia.'},
  forbidden:{icon:ShieldX,title:'You don’t have access',detail:'Your account does not have permission to view this area.'},
  unavailable:{icon:CloudOff,title:'Sokvia is temporarily unavailable',detail:'The service could not be reached. Your drafts remain on this device.'},
  suspended:{icon:ShieldX,title:'Account suspended',detail:'This account cannot access Sokvia. Contact an administrator if you believe this is a mistake.'},
};
export function ErrorPage({type}:{type:keyof typeof content}){const c=content[type];const Icon=c.icon;return <main className="grid min-h-screen place-items-center p-6"><div className="max-w-md text-center"><Brand className="justify-center"/><span className="mx-auto mt-12 grid size-16 place-items-center rounded-3xl surface-2"><Icon className="size-7 text-[var(--brand)]"/></span><p className="mt-6 text-sm font-semibold text-[var(--brand)]">{type==='404'?'Error 404':'Sokvia'}</p><h1 className="mt-2 text-3xl font-bold tracking-[-.04em]">{c.title}</h1><p className="mt-3 leading-7 muted">{c.detail}</p><Link to="/"><Button className="mt-8"><ArrowLeft className="size-4"/>Back home</Button></Link></div></main>}
