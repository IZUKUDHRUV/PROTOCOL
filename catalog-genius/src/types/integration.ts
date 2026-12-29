/** An outside service as the server sees it now. "connected" means that it answered a real test. */
export interface Integration {
  id: string;
  name: string;
  category: string;
  description: string;
  enabled: boolean;
  status: 'off' | 'not_configured' | 'built_in' | 'configured' | 'connected' | 'error';
  message: string | null;
  lastTestedAt: string | null;
  canTest: boolean;
  tools: string[];
}

export interface IntegrationLog {
  id: string;
  timestamp: string;
  integrationId: string;
  action: string;
  status: string;
  detail: string;
}
