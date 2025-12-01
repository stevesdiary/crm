/**
 * Base Repository Interface
 * 
 * Defines the contract for all repository implementations.
 * Provides standard CRUD operations with tenant isolation support.
 */
export interface IBaseRepository<T> {
  /**
   * Create a new entity
   * @param tenantId - Tenant identifier for multi-tenancy
   * @param data - Entity data to create
   * @returns Created entity
   */
  create(tenantId: string, data: Partial<T>): Promise<T>;

  /**
   * Find all entities for a tenant
   * @param tenantId - Tenant identifier
   * @param options - Optional query options (pagination, filtering, sorting)
   * @returns Array of entities
   */
  findAll(
    tenantId: string,
    options?: {
      skip?: number;
      take?: number;
      orderBy?: Record<string, 'asc' | 'desc'>;
      where?: Record<string, any>;
    },
  ): Promise<T[]>;

  /**
   * Find a single entity by ID
   * @param tenantId - Tenant identifier
   * @param id - Entity ID
   * @returns Entity or null if not found
   */
  findOne(tenantId: string, id: string): Promise<T | null>;

  /**
   * Update an entity
   * @param tenantId - Tenant identifier
   * @param id - Entity ID
   * @param data - Partial entity data to update
   * @returns Updated entity
   */
  update(tenantId: string, id: string, data: Partial<T>): Promise<T>;

  /**
   * Delete an entity
   * @param tenantId - Tenant identifier
   * @param id - Entity ID
   * @returns Deleted entity
   */
  delete(tenantId: string, id: string): Promise<T>;

  /**
   * Count entities for a tenant
   * @param tenantId - Tenant identifier
   * @param where - Optional filter conditions
   * @returns Count of entities
   */
  count(tenantId: string, where?: Record<string, any>): Promise<number>;

  /**
   * Check if an entity exists
   * @param tenantId - Tenant identifier
   * @param id - Entity ID
   * @returns True if entity exists
   */
  exists(tenantId: string, id: string): Promise<boolean>;
}
