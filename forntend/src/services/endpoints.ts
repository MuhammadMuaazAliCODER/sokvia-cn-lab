import { api } from './api';
import type { AdminOverview, Attachment, CallConfig, CallRecord, Conversation, CursorPage, DiscoverableUser, Group, GroupPermissions, LoginInput, Message, RegisterInput, ResetAuthorization, SessionResponse, User, VerificationPending } from '../types/contracts';

export const authService = {
  login: (input: LoginInput) => api.post<SessionResponse>('/auth/login', input).then((r) => r.data),
  register: (input: RegisterInput) => api.post<VerificationPending>('/auth/register', input).then((r) => r.data),
  verifyEmail: (verificationId: string, code: string) => api.post<SessionResponse>('/auth/verify-email', { verificationId, code }).then((r) => r.data),
  resendVerification: (verificationId: string) => api.post<VerificationPending>('/auth/verify-email/resend', { verificationId }).then((r) => r.data),
  forgotPassword: (email: string) => api.post<VerificationPending>('/auth/forgot-password', { email }).then((r) => r.data),
  verifyPasswordReset: (verificationId: string, code: string) => api.post<ResetAuthorization>('/auth/password-reset/verify', { verificationId, code }).then((r) => r.data),
  resetPassword: (resetToken: string, password: string) => api.post('/auth/password-reset', { resetToken, password }),
  session: () => api.get<SessionResponse>('/auth/session').then((r) => r.data),
  logout: () => api.post('/auth/logout'),
};

export const chatService = {
  conversations: () => api.get<CursorPage<Conversation>>('/conversations').then((r) => r.data),
  messages: (id: string, cursor?: string) => api.get<CursorPage<Message>>(`/conversations/${id}/messages`, { params: { cursor } }).then((r) => r.data),
  send: (id: string, body: string, clientId: string) => api.post<Message>(`/conversations/${id}/messages`, { body, clientId }).then((r) => r.data),
  createDirect: (memberId: string) => api.post<Conversation>('/conversations', { memberId }).then((r) => r.data),
};

export const mediaService = {
  access: (id: string) => api.get<{ url: string; expiresIn: number }>(`/media/${id}/access`).then((r) => r.data),
  gallery: (conversationId: string, cursor?: string) => api.get<CursorPage<Attachment>>(`/media/conversation/${conversationId}`, { params: { cursor } }).then((r) => r.data),
  uploadProfile: (file: File) => {
    const body = new FormData();
    body.append('file', file);
    return api.post<{ id: string; url: string }>('/media', body, { params: { category: 'profile' } }).then((r) => r.data);
  },
  uploadGroupAvatar: (file: File) => {
    const body = new FormData();
    body.append('file', file);
    return api.post<{ id: string; url: string }>('/media', body, { params: { category: 'group' } }).then((r) => r.data);
  },
};

export const groupService = {
  create: (input: { name: string; description: string; memberIds: string[]; clientId: string }) => api.post<Group>('/groups', input).then((r) => r.data),
  detail: (id: string) => api.get<Group>(`/groups/${id}`).then((r) => r.data),
  update: (id: string, input: { name?: string; description?: string; avatarAttachmentId?: string; removeAvatar?: boolean }) => api.patch<Group>(`/groups/${id}`, input).then((r) => r.data),
  permissions: (id: string, input: GroupPermissions) => api.patch<Group>(`/groups/${id}/permissions`, input).then((r) => r.data),
  addMembers: (id: string, memberIds: string[]) => api.post<Group>(`/groups/${id}/members`, { memberIds }).then((r) => r.data),
  removeMember: (id: string, userId: string) => api.delete<Group>(`/groups/${id}/members/${userId}`).then((r) => r.data),
  changeRole: (id: string, userId: string, role: 'admin'|'member') => api.patch<Group>(`/groups/${id}/members/${userId}/role`, { role }).then((r) => r.data),
  transferOwner: (id: string, userId: string) => api.post<Group>(`/groups/${id}/transfer-owner`, { userId }).then((r) => r.data),
  leave: (id: string) => api.post(`/groups/${id}/leave`),
  delete: (id: string) => api.delete(`/groups/${id}`),
};

export const userService = {
  me: () => api.get<User>('/users/me').then((r) => r.data),
  search: (query: string, cursor?: string) => api.get<CursorPage<DiscoverableUser>>('/users/search', { params: { q: query, cursor } }).then((r) => r.data),
  updateProfile: (displayName: string) => api.patch<User>('/users/me', { displayName }).then((r) => r.data),
};
export const callService = {
  config: () => api.get<CallConfig>('/calls/config').then((response) => response.data),
  history: () => api.get<CursorPage<CallRecord>>('/calls').then((response) => response.data),
};
export const adminService = { overview: () => api.get<AdminOverview>('/admin/overview').then((r) => r.data) };
