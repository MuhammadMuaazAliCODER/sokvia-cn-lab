const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1').trim();

export function resolveWebSocketUrl(apiUrl: string, configuredUrl?: string) {
  const source = configuredUrl?.trim() || apiUrl;
  const url = new URL(source);
  url.protocol = url.protocol === 'https:' || url.protocol === 'wss:' ? 'wss:' : 'ws:';
  url.pathname = '/ws';
  url.search = '';
  url.hash = '';
  return url.toString();
}

export const config = {
  appName: import.meta.env.VITE_APP_NAME || 'Sokvia',
  apiBaseUrl,
  wsUrl: resolveWebSocketUrl(apiBaseUrl, import.meta.env.VITE_WS_URL),
} as const;
