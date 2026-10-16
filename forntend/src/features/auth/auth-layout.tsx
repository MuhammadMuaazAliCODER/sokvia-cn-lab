import { ArrowLeft } from 'lucide-react';
import { Link, Outlet } from 'react-router-dom';
import { Brand } from '../../components/common/brand';
import { ThemeToggle } from '../../components/common/theme-toggle';

export function AuthLayout() {
  return <main className="grid min-h-screen lg:grid-cols-[1fr_1.08fr]">
    <section className="relative hidden overflow-hidden bg-[#0b1420] p-12 text-white lg:flex lg:flex-col lg:justify-between"><div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(84,227,207,.16),transparent_36%),radial-gradient(circle_at_80%_80%,rgba(157,140,255,.13),transparent_35%)]"/><Brand className="relative"/><div className="relative max-w-lg"><p className="text-sm font-semibold uppercase tracking-[.18em] text-[#54e3cf]">Connect. Communicate. Beyond.</p><h1 className="mt-5 text-5xl font-bold leading-tight tracking-[-.045em]">Your conversations deserve a thoughtful home.</h1><p className="mt-5 leading-7 text-white/60">Messages, groups, voice, and video—designed as one calm, resilient experience.</p></div><p className="relative text-xs text-white/35">Secure sessions · Real-time recovery · Accessible by default</p></section>
    <section className="flex min-h-screen flex-col p-5 sm:p-8"><div className="flex items-center justify-between"><Link to="/" className="inline-flex items-center gap-2 text-sm muted hover:text-[var(--text)]"><ArrowLeft className="size-4"/>Home</Link><ThemeToggle/></div><div className="mx-auto flex w-full max-w-md flex-1 items-center py-12"><Outlet/></div></section>
  </main>;
}
