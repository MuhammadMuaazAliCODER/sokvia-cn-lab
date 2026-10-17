import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { EmojiPicker } from './chat-page';

describe('EmojiPicker', () => {
  it('inserts the selected emoji and can be closed', () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(<EmojiPicker onSelect={onSelect} onClose={onClose} />);

    fireEvent.click(screen.getByRole('button', { name: 'Insert 😀' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close emoji picker' }));

    expect(onSelect).toHaveBeenCalledWith('😀');
    expect(onClose).toHaveBeenCalledOnce();
  });
});
