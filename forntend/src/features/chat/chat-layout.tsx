import { ContactRound, LogOut, MessageCircle, MessageSquareHeart, Phone, Settings, UserRound, UsersRound } from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Brand } from '../../components/common/brand';
import { cn, initials } from '../../lib/utils';
import { authService } from '../../services/endpoints';
import { websocketManager } from '../../services/websocket-manager';
import { useAuthStore } from '../../stores/auth-store';
import { useChatStore } from '../../stores/chat-store';
import { NotificationCenter } from '../notifications/notification-center';

const nav = [
  { to: '/app', label: 'Chats', icon: MessageCircle, end: true },
  { to: '/app/groups', label: 'Groups', icon: UsersRound },
  { to: '/app/calls', label: 'Calls', icon: Phone },
  { to: '/app/contacts', label: 'Contacts', icon: ContactRound },
  { to: '/app/feedback', label: 'Support', icon: MessageSquareHeart },
];
const mobileNav = [
  { to: '/app', label: 'Chats', icon: MessageCircle, end: true },
  { to: '/app/contacts', label: 'Contacts', icon: ContactRound },
  { to: '/app/calls', label: 'Calls', icon: Phone },
  { to: '/app/groups', label: 'Groups', icon: UsersRound },
  { to: '/app/feedback', label: 'Support', icon: MessageSquareHeart },
  { to: '/app/profile', label: 'You', icon: UserRound },
];

export function ChatLayout() {
  const user = useAuthStore((state) => state.user)!;
  const clearSession = useAuthStore((state) => state.clearSession);
  const reset = useChatStore((state) => state.reset);
  const connection = useChatStore((state) => state.connectionStatus);
  const navigate = useNavigate();

  const logout = async () => {
    try {
      await authService.logout();
    } finally {
      websocketManager.disconnect();
      reset();
      clearSession();
      navigate('/login', { replace: true });
    }
  };

  return (
    <div className="h-dvh min-h-0 overflow-hidden bg-[var(--shell)] md:p-3">
      <div className="mx-auto grid h-full min-h-0 max-w-[1900px] overflow-hidden md:grid-cols-[92px_minmax(0,1fr)] md:rounded-[28px] md:border md:border-[var(--border)] md:shadow-[var(--shadow)]">
        <aside className="hidden h-full min-h-0 flex-col items-center overflow-hidden border-r border-[var(--border)] bg-[var(--rail)] py-4 md:flex">
          <div className="shrink-0"><Brand compact /></div>
          <nav className="scrollbar-thin mt-7 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto" aria-label="Application">
            {nav.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                title={label}
                className={({ isActive }) => cn(
                  'flex w-[68px] shrink-0 flex-col items-center gap-1.5 rounded-2xl py-2.5 text-[10px] font-medium text-[var(--muted)] transition hover:bg-[var(--panel-2)] hover:text-[var(--text)]',
                  isActive && 'bg-[color-mix(in_srgb,var(--brand)_12%,transparent)] text-[var(--brand)]',
                )}
              >
                <Icon className="size-[19px]" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
          <div className="flex shrink-0 flex-col items-center gap-2 pt-2">
            <NavLink to="/app/settings" aria-label="Settings" className="grid size-10 place-items-center rounded-2xl muted hover:bg-[var(--panel-2)]">
              <Settings className="size-[18px]" />
            </NavLink>
            <button onClick={logout} aria-label="Log out" className="grid size-10 place-items-center rounded-2xl text-[var(--danger)] hover:bg-[color-mix(in_srgb,var(--danger)_10%,transparent)]">
              <LogOut className="size-[18px]" />
            </button>
            <NavLink to="/app/profile" aria-label="Profile" title={user.displayName} className="relative mt-1 grid size-11 place-items-center overflow-hidden rounded-[17px] bg-[var(--violet)] text-xs font-bold text-white ring-2 ring-[var(--border)]">
              {user.avatarUrl?<img src={user.avatarUrl} alt="" className="size-full object-cover"/>:initials(user.displayName)}
              <span className={cn('absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-[var(--rail)]', connection === 'connected' ? 'bg-[var(--brand)]' : 'bg-amber-400')} />
            </NavLink>
          </div>
        </aside>
        <div className="relative h-full min-h-0 min-w-0 overflow-hidden">
          <NotificationCenter />
          <header className="flex h-16 shrink-0 items-center justify-between border-b border-[var(--border)] bg-[var(--panel)] px-4 md:hidden">
            <Brand />
            <div className="flex items-center gap-2">
              <span className={cn('size-2 rounded-full', connection === 'connected' ? 'bg-[var(--brand)]' : 'bg-amber-400')} aria-label={`Connection ${connection}`} />
              <NavLink to="/app/settings" aria-label="Settings" className={({ isActive }) => cn('grid size-10 place-items-center rounded-xl muted', isActive && 'bg-[var(--panel-2)] text-[var(--brand)]')}><Settings className="size-5" /></NavLink>
              <span className="size-10" aria-hidden="true" />
            </div>
          </header>
          <Outlet />
          <nav className="absolute inset-x-0 bottom-0 z-30 grid h-16 grid-cols-6 items-center border-t border-[var(--border)] bg-[color-mix(in_srgb,var(--panel)_95%,transparent)] backdrop-blur md:hidden" aria-label="Mobile navigation">
            {mobileNav.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => cn('grid min-w-0 place-items-center gap-1 text-[9px] muted', isActive && 'text-[var(--brand)]')}>
                <Icon className="size-5" /><span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      </div>
    </div>
  );
}
