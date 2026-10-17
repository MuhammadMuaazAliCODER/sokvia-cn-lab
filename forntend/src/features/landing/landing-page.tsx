import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Check, LockKeyhole, Radio, Star, UsersRound, Video, Zap } from 'lucide-react';
import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { Brand } from '../../components/common/brand';
import { ThemeToggle } from '../../components/common/theme-toggle';
import { Button } from '../../components/ui/button';
import { feedbackService } from '../../services/endpoints';

const features = [
  { icon: LockKeyhole, title: 'Private by design', body: 'Authenticated conversations, protected media access, and server-verified permissions.' },
  { icon: UsersRound, title: 'Groups with clarity', body: 'Member-aware spaces with useful roles, calmer navigation, and fewer distractions.' },
  { icon: Video, title: 'Calls that feel close', body: 'Native WebRTC voice and video calling with honest connection feedback.' },
];

export function LandingPage() {
  const reviews=useQuery({queryKey:['feedback','public'],queryFn:feedbackService.publicReviews,retry:1});
  return <div className="min-h-screen overflow-hidden">
    <header className="fixed inset-x-0 top-0 z-40 px-4 py-4"><nav className="glass mx-auto flex max-w-6xl items-center justify-between rounded-2xl px-4 py-3" aria-label="Primary navigation">
      <Brand /><div className="hidden items-center gap-8 text-sm muted md:flex"><a href="#experience" className="hover:text-[var(--text)]">Experience</a><a href="#principles" className="hover:text-[var(--text)]">Principles</a></div>
      <div className="flex items-center gap-1"><ThemeToggle/><Link to="/login"><Button variant="ghost" className="hidden sm:inline-flex">Sign in</Button></Link><Link to="/register"><Button>Join Sokvia</Button></Link></div>
    </nav></header>

    <main>
      <section className="relative px-5 pb-28 pt-40 sm:pt-48">
        <div className="pointer-events-none absolute left-1/2 top-16 h-[550px] w-[850px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,rgba(84,227,207,.12),transparent_62%)]" />
        <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .55 }} className="relative mx-auto max-w-4xl text-center">
          <div className="mx-auto mb-7 inline-flex items-center gap-2 rounded-full surface-2 px-3 py-1.5 text-xs font-semibold text-[var(--brand)]"><Radio className="size-3.5" /> A quieter kind of real-time</div>
          <h1 className="text-balance text-5xl font-bold tracking-[-.055em] sm:text-7xl lg:text-[86px] lg:leading-[.98]">Every conversation,<br/><span className="text-[var(--brand)]">closer to human.</span></h1>
          <p className="text-balance mx-auto mt-7 max-w-2xl text-lg leading-8 muted">Sokvia brings messages, groups, voice, and video into one thoughtful space—built to keep people connected without getting in the way.</p>
          <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row"><Link to="/register"><Button className="h-12 w-full px-6 sm:w-auto">Create your account <ArrowRight className="size-4" /></Button></Link><Link to="/login"><Button variant="secondary" className="h-12 w-full px-6 sm:w-auto">Open Sokvia</Button></Link></div>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: .18, duration: .65 }} className="relative mx-auto mt-20 max-w-5xl rounded-[28px] border border-[color-mix(in_srgb,var(--brand)_22%,var(--border))] bg-[#0c1420] p-2 shadow-[0_40px_120px_rgba(0,0,0,.45)]">
          <div className="grid min-h-[470px] overflow-hidden rounded-[22px] border border-white/8 md:grid-cols-[260px_1fr]">
            <div className="border-b border-white/8 bg-[#121d2b] p-5 md:border-b-0 md:border-r"><Brand/><div className="mt-8 rounded-xl bg-white/6 p-3 text-sm text-white/60">Search conversations</div><div className="mt-5 space-y-2">{['Product circle','Maya Chen','Weekend plans','Design crew'].map((name,i)=><div key={name} className={`flex items-center gap-3 rounded-xl p-3 ${i===0?'bg-[#1b3042]':''}`}><span className={`size-9 rounded-full ${i===0?'bg-[#54e3cf]':'bg-white/10'}`}/><div><p className="text-sm font-medium text-white">{name}</p><p className="text-xs text-white/45">{i===0?'Nadia is typing…':'Tap to open'}</p></div></div>)}</div></div>
            <div className="relative flex min-h-[430px] flex-col bg-[#0f1825]"><div className="flex items-center justify-between border-b border-white/8 px-5 py-4"><div><p className="font-semibold text-white">Product circle</p><p className="text-xs text-[#54e3cf]">4 people online</p></div><Video className="size-5 text-white/50"/></div><div className="flex flex-1 flex-col justify-end gap-3 p-5 sm:p-8"><div className="max-w-[75%] rounded-2xl rounded-bl-md bg-[#1a2a3e] p-3 text-sm text-white/80">The new flow feels lighter. Want to review it together?</div><div className="ml-auto max-w-[75%] rounded-2xl rounded-br-md bg-[#54e3cf] p-3 text-sm text-[#062924]">Yes — starting a call now. <span className="ml-2 opacity-60">10:42</span></div><div className="mt-3 flex items-center gap-3 rounded-2xl border border-white/8 bg-[#18273a] p-3 text-white/35"><span className="flex-1 text-sm">Write a message…</span><span className="grid size-9 place-items-center rounded-xl bg-[#54e3cf] text-[#062924]"><ArrowRight className="size-4"/></span></div></div></div>
          </div>
        </motion.div>
      </section>

      <section id="experience" className="px-5 py-24"><div className="mx-auto max-w-6xl"><div className="max-w-xl"><p className="text-sm font-semibold uppercase tracking-[.18em] text-[var(--brand)]">One connected experience</p><h2 className="mt-4 text-4xl font-bold tracking-[-.04em] sm:text-5xl">Everything you need.<br/>Nothing you don’t.</h2></div><div className="mt-12 grid gap-4 md:grid-cols-3">{features.map(({icon:Icon,title,body})=><article key={title} className="surface rounded-3xl p-7 transition hover:-translate-y-1 hover:border-[color-mix(in_srgb,var(--brand)_24%,var(--border))]"><span className="grid size-11 place-items-center rounded-2xl bg-[color-mix(in_srgb,var(--brand)_12%,transparent)] text-[var(--brand)]"><Icon className="size-5"/></span><h3 className="mt-8 text-xl font-semibold">{title}</h3><p className="mt-3 text-sm leading-6 muted">{body}</p></article>)}</div></div></section>

      <section id="principles" className="px-5 py-24"><div className="surface mx-auto grid max-w-6xl gap-10 rounded-[32px] p-8 sm:p-12 lg:grid-cols-[1fr_1.1fr] lg:p-16"><div><Zap className="size-7 text-[var(--violet)]"/><h2 className="mt-6 text-4xl font-bold tracking-[-.04em]">Fast where it matters. Calm everywhere else.</h2><p className="mt-5 leading-7 muted">Real-time transport, resilient reconnection, and clear delivery states live beneath an interface designed to stay out of your way.</p></div><div className="grid content-center gap-4">{['Drafts stay with every conversation','Connection changes are always visible','Permissions remain server-authoritative','Media and calls fail honestly and recover gracefully'].map(item=><div key={item} className="flex items-center gap-3 rounded-2xl surface-2 p-4"><Check className="size-5 text-[var(--brand)]"/><span className="text-sm font-medium">{item}</span></div>)}</div></div></section>
      <section id="reviews" className="px-5 py-24"><div className="mx-auto max-w-6xl"><div className="text-center"><p className="text-sm font-semibold uppercase tracking-[.18em] text-[var(--brand)]">From the community</p><h2 className="mt-4 text-4xl font-bold tracking-[-.04em]">What people say about Sokvia</h2><p className="mx-auto mt-3 max-w-xl text-sm leading-6 muted">Only reviews submitted with public-display consent and approved by the Sokvia team appear here.</p></div>{reviews.data?.items.length?<div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">{reviews.data.items.map(review=><article key={review.id} className="surface rounded-3xl p-6"><div className="flex gap-1" aria-label={`${review.rating} out of 5 stars`}>{[1,2,3,4,5].map(value=><Star key={value} className={`size-4 ${value<=review.rating?'fill-amber-400 text-amber-400':'text-[var(--muted)]'}`}/>)}</div><h3 className="mt-5 font-bold">{review.title}</h3><p className="mt-2 line-clamp-5 text-sm leading-6 muted">{review.detail}</p><p className="mt-5 text-xs font-semibold">{review.userName}</p></article>)}</div>:!reviews.isLoading&&<div className="surface mx-auto mt-10 max-w-xl rounded-3xl p-7 text-center"><p className="font-semibold">Community reviews are coming soon.</p><p className="mt-2 text-sm muted">Join Sokvia and share the first approved review from the Support page.</p></div>}</div></section>
    </main>
    <footer className="border-t border-[var(--border)] px-5 py-10"><div className="mx-auto flex max-w-6xl flex-col gap-5 sm:flex-row sm:items-center sm:justify-between"><div><Brand/><p className="mt-3 text-sm muted">Connect. Communicate. Beyond.</p></div><p className="text-xs muted">© {new Date().getFullYear()} Sokvia. Built for meaningful connection.</p></div></footer>
  </div>;
}
