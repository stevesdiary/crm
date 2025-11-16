import { LeadService } from '../../src/services/LeadService';
import { Lead } from '../../src/models/Lead';
import { ActivityService } from '../../src/services/ActivityService';
import { SecurityService } from '../../src/services/SecurityService';

// Mock the models and services
jest.mock('../../src/models/Lead');
jest.mock('../../src/services/AutomationService');
jest.mock('../../src/services/AIService');
jest.mock('../../src/services/SecurityService');
jest.mock('../../src/services/ActivityService');

// Mock ActivityService methods
const mockActivityService = {
  logActivity: jest.fn().mockResolvedValue({ id: 'activity123' }),
};

// Mock SecurityService methods
const mockSecurityService = {
  sanitizeOutput: jest.fn().mockImplementation((data) => data),
  logSecurityEvent: jest.fn().mockResolvedValue(undefined),
};

(ActivityService as jest.MockedClass<typeof ActivityService>).mockImplementation(() => mockActivityService as any);
(SecurityService as jest.MockedClass<typeof SecurityService>).mockImplementation(() => mockSecurityService as any);

describe('LeadService', () => {
  let leadService: LeadService;
  const mockLead = {
    id: 'lead123',
    tenantId: 'tenant123',
    source: 'Website',
    status: 'New',
    ownerId: 'user123',
  };

  beforeEach(() => {
    leadService = new LeadService();
    jest.clearAllMocks();
    mockActivityService.logActivity.mockClear();
    mockSecurityService.sanitizeOutput.mockClear();
    mockSecurityService.logSecurityEvent.mockClear();
  });

  describe('findAll', () => {
    it('should return leads with pagination', async () => {
      const mockResult = { rows: [mockLead], count: 1 };
      (Lead.findAndCountAll as jest.Mock).mockResolvedValue(mockResult);

      const result = await leadService.findAll('tenant123', 1, 10, 'user123');

      expect(Lead.findAndCountAll).toHaveBeenCalledWith({
        where: { tenantId: 'tenant123' },
        include: [{ model: expect.anything(), as: 'contact' }],
        limit: 10,
        offset: 0,
        order: [['createdAt', 'DESC']],
      });
      expect(result).toEqual(mockResult);
    });

    it('should limit page size to prevent data dumps', async () => {
      const mockResult = { rows: [], count: 0 };
      (Lead.findAndCountAll as jest.Mock).mockResolvedValue(mockResult);

      await leadService.findAll('tenant123', 1, 1000, 'user123');

      expect(Lead.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 100 })
      );
    });

    it('should throw error without tenant ID', async () => {
      await expect(leadService.findAll('', 1, 10, 'user123')).rejects.toThrow('Tenant ID required');
    });
  });

  describe('create', () => {
    it('should create lead with security validation', async () => {
      const leadData = { source: 'Website', status: 'New' };
      (Lead.create as jest.Mock).mockResolvedValue(mockLead);

      const result = await leadService.create(leadData, 'tenant123', 'user123');

      expect(Lead.create).toHaveBeenCalledWith(expect.objectContaining({
        id: expect.any(String),
        tenantId: 'tenant123',
        ownerId: 'user123'
      }));
      expect(result).toEqual(mockLead);
    });

    it('should throw error without required fields', async () => {
      await expect(leadService.create({}, '', 'user123')).rejects.toThrow('Tenant ID and Owner ID required');
    });
  });
});