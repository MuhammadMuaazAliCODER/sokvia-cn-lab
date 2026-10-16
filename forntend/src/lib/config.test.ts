import { describe, expect, it } from 'vitest';
import { resolveWebSocketUrl } from './config';

describe('resolveWebSocketUrl', () => {
  it('derives the secure /ws gateway from a production API URL', () => {
    expect(resolveWebSocketUrl('https://sokviabackend.vercel.app/api/v1'))
      .toBe('wss://sokviabackend.vercel.app/ws');
  });

  it('corrects a configured /wss path without changing its host', () => {
    expect(resolveWebSocketUrl(
      'https://sokviabackend.vercel.app/api/v1',
      '  wss://sokviabackend.vercel.app/wss  ',
    )).toBe('wss://sokviabackend.vercel.app/ws');
  });

  it('uses an insecure socket only for an HTTP backend', () => {
    expect(resolveWebSocketUrl('http://127.0.0.1:8000/api/v1'))
      .toBe('ws://127.0.0.1:8000/ws');
  });
});
