export type UserRole = 'user' | 'moderator' | 'admin';
export type AccountStatus = 'active' | 'suspended';
export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'offline' | 'error';

export interface User {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  avatarUrl?: string;
  online?: boolean;
  lastSeen?: string;
}

export interface DiscoverableUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  online: boolean;
  lastSeen?: string;
}

export interface SessionResponse { accessToken: string; user: User }
export interface LoginInput { identifier: string; password: string }
export interface RegisterInput { displayName: string; username: string; email: string; password: string }
export interface VerificationPending { verificationId: string; emailHint: string; expiresAt: string; resendAt: string }
export interface ResetAuthorization { resetToken: string; expiresAt: string }

export interface Conversation {
  id: string;
  kind: 'direct' | 'group';
  title: string;
  avatarUrl?: string;
  lastMessage?: string;
  lastMessageAt?: string;
  unreadCount: number;
  online?: boolean;
  participantId?: string;
}

export type MessageStatus = 'pending' | 'sending' | 'sent' | 'delivered' | 'read' | 'failed';
export interface Attachment {
  id: string;
  originalName: string;
  contentType: string;
  bytes: number;
  resourceType: 'image' | 'video' | 'raw';
  width?: number;
  height?: number;
  duration?: number;
  status: 'ready' | 'failed';
}
export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  clientId: string;
  body: string;
  createdAt: string;
  editedAt?: string;
  replyToId?: string;
  status: MessageStatus;
  attachments?: Attachment[];
  senderName?: string;
  senderAvatarUrl?: string;
}

export type GroupRole = 'owner' | 'admin' | 'member';
export interface GroupPermissions {
  addMembers: 'admins' | 'everyone';
  editInfo: 'admins' | 'everyone';
  sendMessages: 'admins' | 'everyone';
}
export interface GroupMember {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  role: GroupRole;
  online: boolean;
  joinedAt: string;
}
export interface Group {
  id: string;
  name: string;
  description: string;
  avatarUrl?: string;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
  memberCount: number;
  currentUserRole: GroupRole;
  permissions: GroupPermissions;
  members: GroupMember[];
}

export interface MessageReceipt {
  messageId: string;
  conversationId: string;
  userId: string;
  status: 'delivered' | 'read';
  timestamp: string;
}

export interface CursorPage<T> { items: T[]; nextCursor?: string }
export interface WsEnvelope<T = unknown> {
  id: string;
  type: string;
  timestamp: string;
  correlationId?: string;
  payload: T;
}

export interface AppNotification {
  id: string;
  notificationType: string;
  actorId?: string;
  actorName?: string;
  actorAvatarUrl?: string;
  referenceType: 'conversation'|'group'|'call'|'report'|'feedback'|'account';
  referenceId: string;
  title: string;
  preview?: string;
  createdAt: string;
  readAt?: string;
}

export interface NotificationPreferences {
  inAppToasts: boolean;
  privateMessages: boolean;
  groupMessages: boolean;
  callAlerts: boolean;
  groupActivity: boolean;
  sounds: boolean;
  showPreviews: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: string;
  quietHoursEnd: string;
}

export type CallKind = 'audio' | 'video';
export type CallStatus = 'idle' | 'outgoing' | 'ringing' | 'connecting' | 'connected' | 'ended';
export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}
export interface CallConfig {
  iceServers: IceServerConfig[];
  ringTimeoutSeconds: number;
}
export interface CallRecord {
  id: string;
  conversationId: string;
  peerId: string;
  peerName: string;
  peerAvatarUrl?: string;
  kind: CallKind;
  direction: 'incoming' | 'outgoing';
  outcome: string;
  startedAt: string;
  answeredAt?: string;
  endedAt?: string;
}
export interface IncomingCallPayload {
  callId: string;
  conversationId: string;
  kind: CallKind;
  callerId: string;
  calleeId: string;
  callerName: string;
  callerAvatarUrl?: string;
  sdp: RTCSessionDescriptionInit;
}

export interface AdminOverview {
  totalMembers: number;
  activeMembers: number;
  suspendedMembers: number;
  verifiedMembers: number;
  onlineMembers: number;
  activeConnections: number;
  activeConversations: number;
  groups: number;
  messagesToday: number;
  mediaUploads: number;
  activeCalls: number;
  totalMessages: number;
  reports: Record<string, number>;
  activity: Array<{ time: string; messages: number }>;
  registrations: Array<{ time: string; users: number }>;
  range: '24h'|'7d'|'30d';
  instanceScope: string;
}

export interface Page<T> { items:T[]; page:number; limit:number; total:number }
export interface AdminMember extends User { emailVerified:boolean; createdAt:string; activeSessions?:number }
export interface AdminGroup { id:string; name:string; avatarUrl?:string; ownerId:string; ownerName:string; memberCount:number; createdAt:string; status:'active'|'disabled'; description:string }
export interface AdminGroupDetail { id:string;name:string;description:string;ownerId:string;memberCount:number;createdAt:string;status:'active'|'disabled';members:Array<{userId:string;username:string;displayName:string;avatarUrl?:string;role:string;joinedAt:string}> }
export interface AdminReport { id:string; reporterId:string; targetType:'user'|'group'|'message'; targetId:string; category:string; detail:string; status:'pending'|'under_review'|'resolved'|'dismissed'; assignedTo?:string; adminNote:string; createdAt:string; updatedAt?:string }
export interface AuditLog { id:string; actorId:string; actorUsername?:string; action:string; targetType:string; targetId:string; outcome:string; metadata:Record<string,unknown>; createdAt:string }
export interface AdminSettings { registrationEnabled:boolean; groupCreationEnabled:boolean; maxGroupMembers:number; maxUploadBytes:number }
export interface MonitoringSnapshot { scope:string; serverStatus:string; activeConnections:number; onlineUsers:number; activeCalls:number; activeTransfers:number; messagesProcessed:number; connectionAttempts:number; connectionsAccepted:number; connectionFailures:number; disconnections:number; errors:number; heartbeatsReceived:number; reconnections:number; averageConnectionSeconds:number; threadCount:number; startedAt:string; emailDeliveryFailures:number }
export type FeedbackKind = 'review'|'issue'|'suggestion'|'other';
export type FeedbackStatus = 'new'|'reviewing'|'planned'|'resolved'|'closed';
export interface FeedbackItem { id:string;userId:string;userName:string;userAvatarUrl?:string;kind:FeedbackKind;title:string;detail:string;rating?:number;status:FeedbackStatus;adminResponse:string;featured:boolean;allowPublic:boolean;pageUrl?:string;assignedTo?:string;createdAt:string;updatedAt?:string }
export interface PublicReview { id:string;title:string;detail:string;rating:number;userName:string;userAvatarUrl?:string;createdAt:string }
