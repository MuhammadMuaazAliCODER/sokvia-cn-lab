import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createElement, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { websocketManager } from '../../services/websocket-manager';
import { MAX_MEDIA_BYTES, MediaQueue, type PendingMedia, validateFiles } from './media-composer';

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

  it('removes an attachment from the queue after the server confirms it', async () => {
    const upload = vi.spyOn(websocketManager, 'uploadFile').mockResolvedValue({} as never);
    const file = new File(['hello'], 'hello.txt', { type: 'text/plain' });
    const initial: PendingMedia[] = [{ id: 'transfer-id', file, status: 'pending', progress: 0 }];
    function Harness() {
      const [items, setItems] = useState(initial);
      return items.length ? createElement(MediaQueue, { conversationId: 'conversation', items, onChange: setItems }) : createElement('p', null, 'Queue cleared');
    }
    render(createElement(Harness));
    await userEvent.click(screen.getByRole('button', { name: /send files/i }));
    await waitFor(() => expect(screen.getByText('Queue cleared')).toBeInTheDocument());
    expect(upload).toHaveBeenCalledWith('conversation', file, expect.objectContaining({ transferId: 'transfer-id' }));
    upload.mockRestore();
  });
});
