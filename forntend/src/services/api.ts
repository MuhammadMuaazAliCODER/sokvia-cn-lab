import axios, { AxiosError } from 'axios';
import { config } from '../lib/config';
import { useAuthStore } from '../stores/auth-store';

export interface ApiProblem { message: string; status?: number; code?: string }

export const api = axios.create({ baseURL: config.apiBaseUrl, withCredentials: true, timeout: 15_000 });

api.interceptors.request.use((request) => {
  const token = useAuthStore.getState().accessToken;
  if (token) request.headers.Authorization = `Bearer ${token}`;
  return request;
});

let refreshPromise: Promise<string | null> | null = null;
api.interceptors.response.use(undefined, async (error: AxiosError) => {
  const original = error.config as (typeof error.config & { _retried?: boolean });
  const requestPath = original?.url ? new URL(original.url, config.apiBaseUrl).pathname : '';
  const isAuthRequest = requestPath.startsWith('/api/v1/auth/') || requestPath.startsWith('/auth/');
  if (error.response?.status === 401 && original && !original._retried && !isAuthRequest) {
    original._retried = true;
    refreshPromise ??= api.post('/auth/refresh').then(({ data }) => {
      const token = (data as { accessToken: string }).accessToken;
      useAuthStore.getState().setAccessToken(token);
      return token;
    }).catch(() => {
      useAuthStore.getState().clearSession();
      return null;
    }).finally(() => { refreshPromise = null; });
    const token = await refreshPromise;
    if (token) return api(original);
  }
  return Promise.reject(error);
});

export function toApiProblem(error: unknown): ApiProblem {
  if (axios.isAxiosError(error)) {
    if (!error.response) return { message: 'The Sokvia service could not be reached. Check the server and your connection.', code: 'NETWORK' };
    const data = error.response.data as { detail?: string; message?: string; code?: string } | undefined;
    return { message: data?.detail || data?.message || 'The request could not be completed.', status: error.response.status, code: data?.code };
  }
  return { message: 'Something unexpected happened. Please try again.' };
}
