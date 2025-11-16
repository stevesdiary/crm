import request from 'supertest';
import express from 'express';
import { LeadController } from '../../src/controllers/LeadController';
import { LeadService } from '../../src/services/LeadService';
import { Lead } from '../../src/models/Lead';

// Mock the service
jest.mock('../../src/services/LeadService');
jest.mock('../../src/services/AIService');

const MockedLeadService = LeadService as jest.MockedClass<typeof LeadService>;

describe('LeadController', () => {
  let app: express.Application;
  let leadController: LeadController;
  let mockLeadService: jest.Mocked<LeadService>;

  beforeEach(() => {
    jest.clearAllMocks();
    
    mockLeadService = {
      findAll: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      updateStatus: jest.fn(),
      updateScore: jest.fn(),
    } as any;

    MockedLeadService.mockImplementation(() => mockLeadService);
    
    app = express();
    app.use(express.json());
    
    // Mock user context
    app.use((req, res, next) => {
      (req as any).user = { sub: 'user123', email: 'test@example.com', tenantId: 'tenant123' };
      next();
    });

    leadController = new LeadController();
    
    app.get('/leads', (req, res) => leadController.getAll(req, res));
    app.post('/leads', (req, res) => leadController.create(req, res));
    app.get('/leads/:id', (req, res) => leadController.getById(req, res));
  });

  describe('GET /leads', () => {
    it('should return paginated leads', async () => {
      const mockLead = {
        id: 'lead123',
        tenantId: 'tenant123',
        contactId: null,
        source: 'Website',
        status: 'New',
        score: null,
        ownerId: 'user123',
        createdAt: new Date(),
        updatedAt: new Date()
      } as Lead;

      const mockResult = {
        rows: [mockLead],
        count: 1
      };
      mockLeadService.findAll.mockResolvedValue(mockResult);

      const response = await request(app)
        .get('/leads?page=1&limit=10')
        .expect(200);

      expect(response.body).toEqual({
        data: [expect.objectContaining({
          id: 'lead123',
          source: 'Website',
          createdAt: expect.any(String),
          updatedAt: expect.any(String)
        })],
        total: 1,
        page: 1,
        limit: 10
      });
    });

    it('should handle service errors', async () => {
      mockLeadService.findAll.mockRejectedValue(new Error('Database error'));

      await request(app)
        .get('/leads')
        .expect(500);
    });
  });

  describe('POST /leads', () => {
    it('should create new lead', async () => {
      const leadData = { source: 'Website', status: 'New' };
      const mockLead = {
        id: 'lead123',
        tenantId: 'tenant123',
        contactId: null,
        source: 'Website',
        status: 'New',
        score: null,
        ownerId: 'user123',
        createdAt: new Date(),
        updatedAt: new Date()
      } as Lead;
      mockLeadService.create.mockResolvedValue(mockLead);

      const response = await request(app)
        .post('/leads')
        .send(leadData)
        .expect(201);

      expect(response.body).toEqual(expect.objectContaining({
        id: 'lead123',
        source: 'Website',
        createdAt: expect.any(String),
        updatedAt: expect.any(String)
      }));
      expect(mockLeadService.create).toHaveBeenCalledWith(
        leadData,
        'tenant123',
        'user123'
      );
    });
  });

  describe('GET /leads/:id', () => {
    it('should return specific lead', async () => {
      const mockLead = {
        id: 'lead123',
        tenantId: 'tenant123',
        contactId: null,
        source: 'Website',
        status: 'New',
        score: null,
        ownerId: 'user123',
        createdAt: new Date(),
        updatedAt: new Date()
      } as Lead;
      mockLeadService.findById.mockResolvedValue(mockLead);

      const response = await request(app)
        .get('/leads/lead123')
        .expect(200);

      expect(response.body).toEqual(expect.objectContaining({
        id: 'lead123',
        source: 'Website',
        createdAt: expect.any(String),
        updatedAt: expect.any(String)
      }));
    });

    it('should return 404 for non-existent lead', async () => {
      mockLeadService.findById.mockResolvedValue(null);

      await request(app)
        .get('/leads/nonexistent')
        .expect(404);
    });
  });
});