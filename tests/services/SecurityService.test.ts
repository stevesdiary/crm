import { SecurityService } from '../../src/services/SecurityService';

describe('SecurityService', () => {
  let securityService: SecurityService;

  beforeEach(() => {
    securityService = new SecurityService();
  });

  describe('encrypt/decrypt', () => {
    it('should encrypt and decrypt data correctly', () => {
      const originalText = 'sensitive-data@example.com';
      
      const encrypted = securityService.encrypt(originalText);
      const decrypted = securityService.decrypt(encrypted);
      
      expect(encrypted).not.toBe(originalText);
      expect(decrypted).toBe(originalText);
    });

    it('should produce different encrypted values for same input', () => {
      const text = 'test-data';
      
      const encrypted1 = securityService.encrypt(text);
      const encrypted2 = securityService.encrypt(text);
      
      expect(encrypted1).not.toBe(encrypted2);
      expect(securityService.decrypt(encrypted1)).toBe(text);
      expect(securityService.decrypt(encrypted2)).toBe(text);
    });
  });

  describe('hashSensitiveData', () => {
    it('should create consistent hash for same input', () => {
      const data = 'user@example.com';
      
      const hash1 = securityService.hashSensitiveData(data);
      const hash2 = securityService.hashSensitiveData(data);
      
      expect(hash1).toBe(hash2);
      expect(hash1).toHaveLength(64); // SHA-256 hex length
    });
  });

  describe('validateDataAccess', () => {
    it('should allow access for same tenant', () => {
      const result = securityService.validateDataAccess('tenant123', 'tenant123');
      expect(result).toBe(true);
    });

    it('should deny access for different tenants', () => {
      const result = securityService.validateDataAccess('tenant123', 'tenant456');
      expect(result).toBe(false);
    });
  });

  describe('sanitizeOutput', () => {
    it('should remove sensitive fields from output', () => {
      const data = {
        id: 'user123',
        email: 'user@example.com',
        passwordHash: 'hashed-password',
        encryptedData: 'encrypted-value'
      };
      
      const sanitized = securityService.sanitizeOutput(data);
      
      expect(sanitized.id).toBe('user123');
      expect(sanitized.email).toBe('user@example.com');
      expect(sanitized.passwordHash).toBeUndefined();
      expect(sanitized.encryptedData).toBeUndefined();
    });
  });
});