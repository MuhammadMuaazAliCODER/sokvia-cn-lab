import { create } from 'zustand';
import type { User } from '../types/contracts';

interface AuthState {
  user: User | null;
  accessToken: string | null;
  restored: boolean;
  setSession: (user: User, token: string) => void;
  setAccessToken: (token: string) => void;
  markRestored: () => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null, accessToken: null, restored: false,
  setSession: (user, accessToken) => set({ user, accessToken, restored: true }),
  setAccessToken: (accessToken) => set({ accessToken }),
  markRestored: () => set({ restored: true }),
  clearSession: () => set({ user: null, accessToken: null, restored: true }),
}));
