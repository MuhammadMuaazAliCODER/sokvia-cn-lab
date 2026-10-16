import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export function AppSection({ eyebrow, title, detail, icon: Icon, action, children }: {
  eyebrow: string;
  title: string;
  detail: string;
  icon: LucideIcon;
  action?: ReactNode;
  children: ReactNode;
}) {
  return <main className="scrollbar-thin relative h-[calc(100dvh-8rem)] overflow-y-auto bg-[var(--chat-bg)] p-4 md:h-full md:p-7 lg:p-9">
    <div className="pointer-events-none absolute right-[8%] top-0 size-64 rounded-full bg-[color-mix(in_srgb,var(--violet)_8%,transparent)] blur-3xl" />
    <div className="pointer-events-none absolute bottom-10 left-[15%] size-72 rounded-full bg-[color-mix(in_srgb,var(--brand)_7%,transparent)] blur-3xl" />
    <div className="relative mx-auto max-w-6xl">
      <header className="flex flex-col gap-5 rounded-[28px] border border-[var(--border)] bg-[color-mix(in_srgb,var(--panel)_88%,transparent)] p-5 shadow-[var(--shadow)] backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between sm:p-7">
        <div className="flex min-w-0 items-center gap-4">
          <span className="grid size-14 shrink-0 place-items-center rounded-[20px] bg-[linear-gradient(145deg,var(--brand),var(--violet))] text-[var(--brand-ink)] shadow-[0_12px_30px_rgba(84,227,207,.2)]"><Icon className="size-6" /></span>
          <div><p className="text-[10px] font-bold uppercase tracking-[.22em] text-[var(--brand)]">{eyebrow}</p><h1 className="mt-1 text-2xl font-bold tracking-[-.04em] sm:text-3xl">{title}</h1><p className="mt-1 max-w-2xl text-sm leading-6 muted">{detail}</p></div>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      <div className="mt-5">{children}</div>
    </div>
  </main>;
}

export function EmptyPanel({ icon: Icon, title, detail }: { icon: LucideIcon; title: string; detail: string }) {
  return <div className="grid min-h-72 place-items-center rounded-[28px] border border-dashed border-[var(--border)] bg-[color-mix(in_srgb,var(--panel)_70%,transparent)] p-8 text-center">
    <div><span className="mx-auto grid size-14 place-items-center rounded-2xl bg-[color-mix(in_srgb,var(--brand)_12%,transparent)] text-[var(--brand)]"><Icon className="size-6" /></span><h2 className="mt-4 font-bold">{title}</h2><p className="mx-auto mt-2 max-w-sm text-sm leading-6 muted">{detail}</p></div>
  </div>;
}
