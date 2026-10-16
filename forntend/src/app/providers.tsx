import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, useEffect } from 'react';
import { CallLayer } from '../features/calls/call-overlay';
import { authService } from '../services/endpoints';
import { websocketManager } from '../services/websocket-manager';
import { useAuthStore } from '../stores/auth-store';

const queryClient=new QueryClient({defaultOptions:{queries:{staleTime:30_000,refetchOnWindowFocus:false}}});
export function AppProviders({children}:{children:ReactNode}){const setSession=useAuthStore(s=>s.setSession);const markRestored=useAuthStore(s=>s.markRestored);const user=useAuthStore(s=>s.user);useEffect(()=>{if(useAuthStore.getState().restored)return;authService.session().then(s=>setSession(s.user,s.accessToken)).catch(markRestored);},[markRestored,setSession]);useEffect(()=>{if(user)void websocketManager.connect();return()=>{if(!useAuthStore.getState().user)websocketManager.disconnect();};},[user]);return <QueryClientProvider client={queryClient}>{children}<CallLayer/></QueryClientProvider>}
