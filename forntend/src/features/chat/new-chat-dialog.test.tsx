import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { userService } from '../../services/endpoints';
import { NewChatDialog } from './new-chat-dialog';

vi.mock('../../services/endpoints', () => ({
  userService: { search: vi.fn() },
}));

describe('NewChatDialog', () => {
  it('debounces server search and selects a real result', async () => {
    vi.mocked(userService.search).mockResolvedValue({
      items: [{ id: 'user-b', username: 'sokvia_b', displayName: 'Sokvia User B', online: true }],
    });
    const onSelect = vi.fn();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={queryClient}><NewChatDialog open creating={false} onClose={vi.fn()} onSelect={onSelect}/></QueryClientProvider>);

    await userEvent.type(screen.getByLabelText('Search Sokvia members'), 'sokvia_b');
    await waitFor(() => expect(userService.search).toHaveBeenCalledTimes(1));
    expect(userService.search).toHaveBeenCalledWith('sokvia_b');
    await userEvent.click(await screen.findByRole('button', { name: /Sokvia User B/ }));
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'user-b' }));
  });
});
