import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { AxiosError, AxiosHeaders } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './api';

const originalAdapter = api.defaults.adapter;

function unauthorized(config: InternalAxiosRequestConfig) {
  return new AxiosError(
    'Unauthorized',
    'ERR_BAD_REQUEST',
    config,
    undefined,
    {
      config,
      data: { detail: 'Unauthorized' },
      headers: new AxiosHeaders(),
      status: 401,
      statusText: 'Unauthorized',
    },
  );
}

afterEach(() => {
  api.defaults.adapter = originalAdapter;
  vi.restoreAllMocks();
});

describe('API authentication recovery', () => {
  it('does not recursively refresh when session restoration returns 401', async () => {
    const adapter = vi.fn<AxiosAdapter>(async (config) => {
      throw unauthorized(config);
    });
    api.defaults.adapter = adapter;

    await expect(api.get('/auth/session')).rejects.toMatchObject({ response: { status: 401 } });
    expect(adapter).toHaveBeenCalledTimes(1);
  });

  it('settles after a protected request and its refresh both return 401', async () => {
    const adapter = vi.fn<AxiosAdapter>(async (config) => {
      throw unauthorized(config);
    });
    api.defaults.adapter = adapter;

    await expect(api.get('/conversations')).rejects.toMatchObject({ response: { status: 401 } });
    expect(adapter).toHaveBeenCalledTimes(2);
    expect(adapter.mock.calls.map(([request]) => request.url)).toEqual([
      '/conversations',
      '/auth/refresh',
    ]);
  });
});
