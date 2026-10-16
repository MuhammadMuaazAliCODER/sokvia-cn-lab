import { describe, expect, it, vi } from 'vitest';
import { MAX_MEDIA_BYTES, validateFiles } from './media-composer';

describe('media attachment validation', () => {
  it('accepts supported files and gives them transfer ids', () => {
    vi.stubGlobal('crypto', { ...crypto, randomUUID: () => 'transfer-id' });
    const file = new File(['hello'], 'hello.txt', { type: 'text/plain' });
    const result = validateFiles([file]);
    expect(result.errors).toEqual([]);
    expect(result.accepted[0]).toMatchObject({ id: 'transfer-id', file, status: 'pending' });
    vi.unstubAllGlobals();
  });

  it('rejects unsupported and oversized files', () => {
    const executable = new File(['unsafe'], 'unsafe.exe', { type: 'application/x-msdownload' });
    const oversized = new File(['x'], 'large.pdf', { type: 'application/pdf' });
    Object.defineProperty(oversized, 'size', { value: MAX_MEDIA_BYTES + 1 });
    const result = validateFiles([executable, oversized]);
    expect(result.accepted).toHaveLength(0);
    expect(result.errors.join(' ')).toContain('unsupported file type');
    expect(result.errors.join(' ')).toContain('maximum size');
  });
});
