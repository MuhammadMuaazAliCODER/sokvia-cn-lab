import { Navigate, Outlet, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { LoadingBlock } from '../components/common/feedback';
import { useAuthStore } from '../stores/auth-store';
import type { UserRole } from '../types/contracts';

export function ProtectedRoute({ roles, children }: { roles?: UserRole[]; children?: ReactNode }) {
  const { user, restored } = useAuthStore(); const location = useLocation();
  if (!restored) return <main className="grid min-h-screen place-items-center"><div className="w-80"><LoadingBlock label="Restoring your session"/></div></main>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (user.status === 'suspended') return <Navigate to="/suspended" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/forbidden" replace />;
  return children ?? <Outlet/>;
}
