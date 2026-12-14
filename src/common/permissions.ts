/**
 * Permission catalogue. Permissions are "resource:action" strings.
 * "*" grants everything. Tenants can override any role via RoleDefinition rows.
 */
export const RESOURCES = [
  'contacts',
  'leads',
  'smartlists',
  'opportunities',
  'pipeline',
  'quotes',
  'orders',
  'engagement',
  'campaigns',
  'interactions',
  'tickets',
  'kb',
  'field_service',
  'integrations',
  'roles',
  'users',
  'audit',
  'webhooks',
  'workflows',
  'gdpr',
  'files',
  'accounts',
  'tasks',
  'analytics',
] as const;

export const ACTIONS = ['read', 'write'] as const;

export const ALL_PERMISSIONS: string[] = RESOURCES.flatMap((r) => ACTIONS.map((a) => `${r}:${a}`));

const readAll = RESOURCES.filter((r) => !['roles', 'users', 'integrations', 'audit', 'webhooks', 'workflows', 'gdpr'].includes(r)).map((r) => `${r}:read`);
const writeSet = (...rs: string[]) => rs.map((r) => `${r}:write`);

export const DEFAULT_ROLES: Record<string, { description: string; permissions: string[] }> = {
  admin: { description: 'Full access to everything', permissions: ['*'] },
  manager: {
    description: 'Sales, marketing and service management',
    permissions: [
      ...readAll,
      'roles:read',
      'users:read',
      'integrations:read',
      'workflows:read',
      'workflows:write',
      'webhooks:read',
      ...writeSet('contacts', 'leads', 'smartlists', 'opportunities', 'pipeline', 'quotes', 'orders', 'engagement', 'campaigns', 'interactions', 'tickets', 'kb', 'field_service', 'files', 'accounts', 'tasks'),
    ],
  },
  sales: {
    description: 'Contacts, leads, deals, quotes and outreach',
    permissions: [
      ...readAll,
      ...writeSet('contacts', 'leads', 'smartlists', 'opportunities', 'quotes', 'orders', 'engagement', 'interactions', 'files', 'accounts', 'tasks'),
    ],
  },
  support: {
    description: 'Tickets, knowledge base and customer communication',
    permissions: [
      'contacts:read',
      'interactions:read',
      'tickets:read',
      'kb:read',
      'field_service:read',
      ...writeSet('interactions', 'tickets', 'kb', 'files', 'tasks'),
    ],
  },
  technician: {
    description: 'Field technicians: work orders and tickets',
    permissions: ['contacts:read', 'tickets:read', 'field_service:read', 'field_service:write'],
  },
  viewer: { description: 'Read-only access', permissions: readAll },
  // Legacy default role assigned by /auth/signup before RBAC existed
  user: {
    description: 'Standard user (legacy default)',
    permissions: [...readAll, ...writeSet('contacts', 'leads', 'opportunities', 'interactions', 'tickets', 'tasks', 'accounts')],
  },
};

export function permissionMatches(granted: string[], required: string): boolean {
  if (granted.includes('*')) return true;
  if (granted.includes(required)) return true;
  const [resource] = required.split(':');
  return granted.includes(`${resource}:*`);
}
