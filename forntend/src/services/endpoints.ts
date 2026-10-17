import { api } from './api';
import type { AdminGroup, AdminGroupDetail, AdminMember, AdminOverview, AdminReport, AdminSettings, AppNotification, Attachment, AuditLog, CallConfig, CallRecord, Conversation, CursorPage, DiscoverableUser, FeedbackItem, FeedbackKind, FeedbackStatus, Group, GroupPermissions, LoginInput, Message, MonitoringSnapshot, NotificationPreferences, Page, PublicReview, RegisterInput, ResetAuthorization, SessionResponse, User, VerificationPending } from '../types/contracts';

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
  markRead: (id: string) => api.post<{ conversationId: string; readCount: number; readAt: string }>(`/conversations/${id}/read`).then((r) => r.data),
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
export const reportService = { create: (input:{targetType:'user'|'group'|'message';targetId:string;category:'spam'|'harassment'|'other';detail:string}) => api.post<{id:string;status:string}>('/reports',input).then(r=>r.data) };
export const feedbackService = {
  create: (input:{kind:FeedbackKind;title:string;detail:string;rating?:number;allowPublic:boolean;pageUrl?:string}) => api.post<FeedbackItem>('/feedback',input).then(r=>r.data),
  mine: () => api.get<{items:FeedbackItem[]}>('/feedback').then(r=>r.data),
  publicReviews: () => api.get<{items:PublicReview[]}>('/feedback/public/reviews').then(r=>r.data),
};
export const notificationService = {
  list: (unread=false,cursor?:string) => api.get<CursorPage<AppNotification>>('/notifications',{params:{unread,cursor}}).then(r=>r.data),
  unreadCount: () => api.get<{count:number}>('/notifications/unread-count').then(r=>r.data),
  markRead: (id:string) => api.patch<AppNotification>(`/notifications/${id}/read`).then(r=>r.data),
  markAllRead: () => api.post<{updated:number}>('/notifications/read-all').then(r=>r.data),
  dismiss: (id:string) => api.delete(`/notifications/${id}`),
  clearRead: () => api.delete<{dismissed:number}>('/notifications').then(r=>r.data),
  preferences: () => api.get<NotificationPreferences>('/notifications/preferences').then(r=>r.data),
  updatePreferences: (input:NotificationPreferences) => api.put<NotificationPreferences>('/notifications/preferences',input).then(r=>r.data),
};
export const adminService = {
  overview: (range:'24h'|'7d'|'30d'='24h') => api.get<AdminOverview>('/admin/overview',{params:{range}}).then(r=>r.data),
  users: (params:Record<string,unknown>) => api.get<Page<AdminMember>>('/admin/users',{params}).then(r=>r.data),
  user: (id:string) => api.get<AdminMember>(`/admin/users/${id}`).then(r=>r.data),
  updateUser: (id:string,input:{status?:string;role?:string;reason?:string}) => api.patch<AdminMember>(`/admin/users/${id}`,input).then(r=>r.data),
  revokeSessions: (id:string) => api.post<{revokedSessions:number;closedConnections:number}>(`/admin/users/${id}/revoke-sessions`).then(r=>r.data),
  groups: (params:Record<string,unknown>) => api.get<Page<AdminGroup>>('/admin/groups',{params}).then(r=>r.data),
  group: (id:string) => api.get<AdminGroupDetail>(`/admin/groups/${id}`).then(r=>r.data),
  moderateGroup: (id:string,status:'active'|'disabled',reason:string) => api.patch(`/admin/groups/${id}`,{status,reason}).then(r=>r.data),
  monitoring: () => api.get<MonitoringSnapshot>('/admin/monitoring').then(r=>r.data),
  reports: (params:Record<string,unknown>) => api.get<Page<AdminReport>>('/admin/reports',{params}).then(r=>r.data),
  reviewReport: (id:string,status:AdminReport['status'],note:string) => api.patch(`/admin/reports/${id}`,{status,note}).then(r=>r.data),
  auditLogs: (params:Record<string,unknown>) => api.get<Page<AuditLog>>('/admin/audit-logs',{params}).then(r=>r.data),
  settings: () => api.get<AdminSettings>('/admin/settings').then(r=>r.data),
  updateSettings: (input:AdminSettings) => api.put<AdminSettings>('/admin/settings',input).then(r=>r.data),
  feedback: (params:Record<string,unknown>) => api.get<Page<FeedbackItem>>('/admin/feedback',{params}).then(r=>r.data),
  reviewFeedback: (id:string,input:{status:FeedbackStatus;adminResponse:string;featured:boolean}) => api.patch<FeedbackItem>(`/admin/feedback/${id}`,input).then(r=>r.data),
};
