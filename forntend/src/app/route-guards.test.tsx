import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '../stores/auth-store';
import { ProtectedRoute } from './route-guards';

describe('ProtectedRoute', () => {
  beforeEach(() => useAuthStore.setState({ user: null, accessToken: null, restored: true }));
  it('redirects signed-out visitors', () => { render(<MemoryRouter initialEntries={['/private']}><Routes><Route path="/login" element={<p>Login page</p>}/><Route element={<ProtectedRoute/>}><Route path="/private" element={<p>Private page</p>}/></Route></Routes></MemoryRouter>); expect(screen.getByText('Login page')).toBeInTheDocument(); });
});
