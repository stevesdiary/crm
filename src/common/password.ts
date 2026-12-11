import * as argon2 from 'argon2';
import * as bcryptjs from 'bcryptjs';

/** Argon2id at the OWASP minimum profile (19 MiB, 2 passes, 1 lane). */
const OPTIONS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (plain: string): Promise<string> => argon2.hash(plain, OPTIONS);

const isLegacyBcrypt = (hash: string) => /^\$2[aby]\$/.test(hash);

/**
 * Verifies argon2 hashes and, for accounts created before the switch, legacy bcrypt hashes
 * (via pure-JS bcryptjs, no native build). `needsRehash` tells the caller to upgrade the stored hash.
 */
export async function verifyPassword(hash: string, plain: string): Promise<{ valid: boolean; needsRehash: boolean }> {
  try {
    if (hash.startsWith('$argon2')) {
      const valid = await argon2.verify(hash, plain);
      return { valid, needsRehash: valid && argon2.needsRehash(hash, OPTIONS) };
    }
    if (isLegacyBcrypt(hash)) {
      const valid = await bcryptjs.compare(plain, hash);
      return { valid, needsRehash: valid };
    }
  } catch {
    // malformed hash: treat as invalid
  }
  return { valid: false, needsRehash: false };
}

let dummy: Promise<string> | undefined;
/** Burn comparable CPU time when the user does not exist, so response time does not reveal valid emails. */
export async function dummyVerify(plain: string): Promise<void> {
  dummy ??= hashPassword('not-a-real-password');
  await verifyPassword(await dummy, plain);
}
