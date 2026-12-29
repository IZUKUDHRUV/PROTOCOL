export interface ApiWorkspace {
  id: string;
  name: string;
  kind: 'live' | 'sandbox';
  dailyCredits: number | null;
}

export interface ApiKey {
  id: string;
  workspaceId: string;
  name: string;
  hint: string;
  scopes: string[];
  status: 'active' | 'expired' | 'revoked';
  createdAt: string;
  expiresAt: string | null;
  ratePerMinute: number;
  dailyCredits: number | null;
}

export interface DeveloperOverview {
  workspaces: ApiWorkspace[];
  keys: ApiKey[];
  audit: Array<{ id: string; at: string; username: string; action: string; name: string; workspaceId: string }>;
  scopes: Array<{ name: string; description: string }>;
  creditCosts: Record<string, number>;
  isAdmin: boolean;
}

export interface UsageEntry {
  id: string;
  at: string;
  keyId: string | null;
  via: 'rest' | 'mcp';
  operation: string;
  status: number;
  code: string | null;
  ms: number;
  credits: number;
}

export interface ApiUsage {
  entries: UsageEntry[];
  days: Record<string, { requests: number; errors: number; credits: number }>;
}

export interface NewApiKey {
  name: string;
  scopes: string[];
  expiresAt: string | null;
  ratePerMinute: number;
  dailyCredits: number | null;
}

export interface McpServerInfo {
  endpoint: string;
  protocolVersions: string[];
  tools: Array<{ name: string; title: string; description: string; scopes: string[]; readOnly: boolean }>;
}
