import { Accessibility, Bell, MoonStar, Settings, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { AppSection } from '../../components/layout/app-section';
import { ThemeToggle } from '../../components/common/theme-toggle';

export function SettingsPage(){
  return <AppSection eyebrow="Preferences" title="Settings" detail="Make Sokvia comfortable for your eyes, attention, and workflow." icon={Settings}>
    <div className="grid gap-4 lg:grid-cols-2">
      <SettingCard icon={MoonStar} title="Appearance" detail="Switch between Sokvia's accessible light and midnight themes."><ThemeToggle/></SettingCard>
      <SettingCard icon={Accessibility} title="Reduced motion" detail="Sokvia follows your device's reduced-motion accessibility preference."><span className="rounded-full bg-[color-mix(in_srgb,var(--brand)_12%,transparent)] px-3 py-1.5 text-xs font-semibold text-[var(--brand)]">System controlled</span></SettingCard>
      <SettingCard icon={Bell} title="Notifications" detail="Browser notifications remain off until permission and server support are available."><span className="rounded-full bg-[var(--panel-2)] px-3 py-1.5 text-xs muted">Not enabled</span></SettingCard>
      <SettingCard icon={ShieldCheck} title="Privacy" detail="Private files use authorized delivery; calls use WebRTC with Sokvia signaling."><span className="rounded-full bg-[color-mix(in_srgb,var(--violet)_12%,transparent)] px-3 py-1.5 text-xs font-semibold text-[var(--violet)]">Protected</span></SettingCard>
    </div>
  </AppSection>;
}

function SettingCard({icon:Icon,title,detail,children}:{icon:typeof Settings;title:string;detail:string;children:ReactNode}){return <section className="flex items-center gap-4 rounded-[24px] border border-[var(--border)] bg-[var(--panel)] p-5"><span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[var(--panel-2)] text-[var(--brand)]"><Icon className="size-5"/></span><div className="min-w-0 flex-1"><h2 className="font-bold">{title}</h2><p className="mt-1 text-xs leading-5 muted">{detail}</p></div>{children}</section>}
