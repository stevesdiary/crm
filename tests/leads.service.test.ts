import { LeadsService } from '../src/leads/leads.service';
import { LeadsRepository } from '../src/leads/leads.repository';
import { EventsService } from '../src/events/events.service';

describe('LeadsService', () => {
  const repo = {
    create: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    findByStatus: jest.fn(),
    findByAssignee: jest.fn(),
    updateScore: jest.fn(),
  };
  const events = { emit: jest.fn() };
  const service = new LeadsService(repo as unknown as LeadsRepository, events as unknown as EventsService, {} as any, {} as any);

  beforeEach(() => jest.resetAllMocks());

  it('always passes the tenant to the repository', async () => {
    repo.create.mockResolvedValue({ id: 'l1', status: 'new' });
    await service.create('t1', { firstName: 'A' });
    await service.findAll('t1');
    await service.findOne('t1', 'l1');
    await service.update('t1', 'l1', { status: 'contacted' });
    await service.remove('t1', 'l1');
    await service.findByStatus('t1', 'new');
    await service.findByAssignee('t1', 'u1');
    await service.updateScore('t1', 'l1', 70);

    expect(repo.create).toHaveBeenCalledWith('t1', { firstName: 'A' });
    expect(events.emit).toHaveBeenCalledWith('t1', 'lead.created', expect.objectContaining({ id: 'l1' }));
    for (const fn of [repo.findAll, repo.findOne, repo.update, repo.delete, repo.findByStatus, repo.findByAssignee, repo.updateScore]) {
      expect(fn.mock.calls[0][0]).toBe('t1');
    }
  });

  it('returns what the repository returns and surfaces its errors', async () => {
    repo.findOne.mockResolvedValue({ id: 'l1', status: 'new' });
    await expect(service.findOne('t1', 'l1')).resolves.toEqual({ id: 'l1', status: 'new' });
    repo.update.mockRejectedValue(new Error('boom'));
    await expect(service.update('t1', 'l1', {})).rejects.toThrow('boom');
  });
});
