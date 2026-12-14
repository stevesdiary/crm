/** Fields that must never leave the server on a user object. */
const PRIVATE_FIELDS = ['password', 'totpSecret', 'recoveryCodes'] as const;

export function publicUser<T extends Record<string, any>>(user: T): Omit<T, (typeof PRIVATE_FIELDS)[number]> {
  const copy: Record<string, any> = { ...user };
  for (const f of PRIVATE_FIELDS) delete copy[f];
  return copy as Omit<T, (typeof PRIVATE_FIELDS)[number]>;
}
