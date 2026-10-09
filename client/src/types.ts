export type Priority = 'urgent' | 'important' | 'fyi' | 'critical' | 'high' | 'medium' | 'low';
export type ProviderId = 'whatsapp' | 'telegram' | 'slack' | 'discord' | 'email' | 'android' | 'generic';
export type ConnectionStatus = 'connected' | 'configured' | 'needs-setup' | 'scaffold-only' | 'demo';
export type AppView = 'dashboard' | 'whatsapp' | 'slack' | 'telegram' | 'discord' | 'android' | 'integrations' | 'settings';

export type CatchUpMessage = {
  id: string;
  sender: string;
  timestamp: string;
  text: string;
  isOutgoing?: boolean;
  mention?: boolean;
  priority?: Priority;
  status?: 'sent' | 'delivered' | 'read';
  summary?: string;
  category?: string;
  actionItems?: string[];
  deadlines?: string[];
};

export type Conversation = {
  id: string;
  conversationId?: string;
  source: ProviderId;
  sourceLabel: string;
  conversationName: string;
  avatarUrl?: string;
  initials: string;
  color: string;
  unreadCount: number;
  lastActivity: string;
  statusText?: string;
  isGroup?: boolean;
  participants?: string[];
  topic?: string;
  summaryStatus: 'Ready' | 'Needs review';
  summaryGeneratedAt: string;
  summary: string;
  importantUpdates: string[];
  decisions: string[];
  mentions: string[];
  actionItems: { id: string; title: string; due: string; done: boolean; priority: Priority }[];
  deadlines: { id: string; title: string; when: string; priority: Priority }[];
  messages: CatchUpMessage[];
  demo: boolean;
  origin?: 'sample' | 'imported' | 'synced';
};

export type Provider = {
  id: ProviderId;
  name: string;
  status: ConnectionStatus;
  method: string;
  description: string;
  permissions: string;
  action: string;
};

export type BackendTask = {
  id: string;
  messageId: string;
  title: string;
  detail: string;
  due: string;
  done: boolean;
  source: string;
  priority: string;
};

export type BackendDeadline = {
  id: string;
  title: string;
  when: string;
  detail: string;
  source: string;
  priority: string;
};

export type BackendMessage = {
  id: string;
  source: string;
  sender: string;
  text: string;
  timestamp: number | string;
  summary: string;
  category: string;
  priority: string;
  reason: string;
  action_items: string[];
  deadlines: string[];
  mentions: string[];
  confidence: number;
};
