import { Request, Response, NextFunction } from 'express';
import { validateInput, preventSQLInjection, enforceTenantIsolation } from '../src/middleware/security.middleware';

describe('Security Middleware', () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let mockNext: NextFunction;

  beforeEach(() => {
    mockReq = {};
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    mockNext = jest.fn();
  });

  describe('validateInput', () => {
    it('should sanitize XSS in request body', () => {
      mockReq.body = { name: '<script>alert("xss")</script>John' };
      
      validateInput(mockReq as Request, mockRes as Response, mockNext);
      
      expect(mockReq.body.name).toBe('John');
      expect(mockNext).toHaveBeenCalled();
    });

    it('should sanitize nested objects', () => {
      mockReq.body = { 
        user: { 
          name: '<script>alert("xss")</script>John',
          email: 'john@example.com'
        }
      };
      
      validateInput(mockReq as Request, mockRes as Response, mockNext);
      
      expect(mockReq.body.user.name).toBe('John');
      expect(mockReq.body.user.email).toBe('john@example.com');
    });
  });

  describe('preventSQLInjection', () => {
    it('should block SQL injection attempts', () => {
      mockReq.body = { query: "'; DROP TABLE users; --" };
      
      preventSQLInjection(mockReq as Request, mockRes as Response, mockNext);
      
      expect(mockRes.status).toHaveBeenCalledWith(400);
      expect(mockRes.json).toHaveBeenCalledWith({ message: 'Invalid input detected' });
      expect(mockNext).not.toHaveBeenCalled();
    });

    it('should allow safe input', () => {
      mockReq.body = { name: 'John Doe', email: 'john@example.com' };
      
      preventSQLInjection(mockReq as Request, mockRes as Response, mockNext);
      
      expect(mockNext).toHaveBeenCalled();
    });
  });

  describe('enforceTenantIsolation', () => {
    it('should block requests without tenant context', () => {
      (mockReq as any).user = { sub: 'user123' };
      
      enforceTenantIsolation(mockReq as Request, mockRes as Response, mockNext);
      
      expect(mockRes.status).toHaveBeenCalledWith(403);
      expect(mockRes.json).toHaveBeenCalledWith({ message: 'Tenant context required' });
    });

    it('should allow requests with valid tenant', () => {
      (mockReq as any).user = { sub: 'user123', tenantId: 'tenant123' };
      
      enforceTenantIsolation(mockReq as Request, mockRes as Response, mockNext);
      
      expect(mockNext).toHaveBeenCalled();
    });
  });
});