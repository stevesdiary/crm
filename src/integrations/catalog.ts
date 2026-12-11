export interface ProviderField { key: string; label: string; secret: boolean }
export interface ProviderDef {
  provider: string;
  category: 'email' | 'chat' | 'accounting' | 'erp';
  label: string;
  /** true when the connector really calls the provider today */
  live: boolean;
  fields: ProviderField[];
  /** For webhook connectors: hosts the URL must belong to (SSRF guard). */
  allowedHosts?: { exact?: string[]; suffix?: string[] };
  help: string;
}

export const CATALOG: ProviderDef[] = [
  {
    provider: 'slack', category: 'chat', label: 'Slack', live: true,
    fields: [{ key: 'webhookUrl', label: 'Incoming webhook URL', secret: true }],
    allowedHosts: { exact: ['hooks.slack.com'] },
    help: 'Posts deal, quote and ticket alerts to a channel.',
  },
  {
    provider: 'teams', category: 'chat', label: 'Microsoft Teams', live: true,
    fields: [{ key: 'webhookUrl', label: 'Workflow / incoming webhook URL', secret: true }],
    allowedHosts: { exact: ['outlook.office.com'], suffix: ['.webhook.office.com', '.logic.azure.com', '.environment.api.powerplatform.com'] },
    help: 'Posts alerts to a Teams channel.',
  },
  { provider: 'gmail', category: 'email', label: 'Gmail / Google Workspace', live: false, fields: [{ key: 'clientId', label: 'OAuth client ID', secret: false }, { key: 'clientSecret', label: 'OAuth client secret', secret: true }], help: 'Two-way email sync (connector pending).' },
  { provider: 'outlook', category: 'email', label: 'Outlook / Microsoft 365', live: false, fields: [{ key: 'clientId', label: 'App (client) ID', secret: false }, { key: 'clientSecret', label: 'Client secret', secret: true }], help: 'Two-way email sync (connector pending).' },
  { provider: 'quickbooks', category: 'accounting', label: 'QuickBooks Online', live: false, fields: [{ key: 'clientId', label: 'Client ID', secret: false }, { key: 'clientSecret', label: 'Client secret', secret: true }], help: 'Push accepted orders as invoices (connector pending).' },
  { provider: 'xero', category: 'accounting', label: 'Xero', live: false, fields: [{ key: 'clientId', label: 'Client ID', secret: false }, { key: 'clientSecret', label: 'Client secret', secret: true }], help: 'Push accepted orders as invoices (connector pending).' },
  { provider: 'sap', category: 'erp', label: 'SAP', live: false, fields: [{ key: 'baseUrl', label: 'API base URL', secret: false }, { key: 'apiKey', label: 'API key', secret: true }], help: 'Sync orders and products (connector pending).' },
  { provider: 'netsuite', category: 'erp', label: 'NetSuite', live: false, fields: [{ key: 'accountId', label: 'Account ID', secret: false }, { key: 'tokenSecret', label: 'Token secret', secret: true }], help: 'Sync orders and products (connector pending).' },
];

export const providerDef = (p: string) => CATALOG.find((c) => c.provider === p);
