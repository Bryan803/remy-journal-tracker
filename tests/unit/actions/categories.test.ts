import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  createCategory,
  updateCategory,
  deleteCategory,
  getCategories,
  getCategoryById,
  createDefaultCategories,
} from '@/actions/categories';

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(),
}));

import { createClient } from '@/lib/supabase/server';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

function createMockSupabase() {
  const mock: any = {
    auth: {
      getUser: vi.fn(),
    },
    from: vi.fn(() => mock),
    insert: vi.fn(() => mock),
    update: vi.fn(() => mock),
    delete: vi.fn(() => mock),
    select: vi.fn(() => mock),
    eq: vi.fn(() => mock),
    order: vi.fn(() => mock),
    limit: vi.fn(() => mock),
    single: vi.fn(() => mock),
  };
  return mock;
}

let mockSupabase: any;

beforeEach(() => {
  vi.clearAllMocks();
  mockSupabase = createMockSupabase();
  (createClient as any).mockResolvedValue(mockSupabase);
});

describe('Categories Actions', () => {
  describe('createCategory', () => {
    it('should return error when user is not authenticated', async () => {
      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: new Error('Not authenticated'),
      });

      const result = await createCategory({ name: 'Test', color: '#000' });

      expect(result.error).toBeInstanceOf(Error);
      expect(result.error?.message).toBe('Unauthorized');
    });

    it('should create category when authenticated', async () => {
      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: { id: 'user-1' } },
        error: null,
      });
      mockSupabase.single.mockResolvedValue({
        data: { id: 'cat-1', name: 'Test', color: '#000' },
        error: null,
      });

      await createCategory({ name: 'Test', color: '#000' });

      expect(mockSupabase.from).toHaveBeenCalledWith('categories');
    });
  });

  describe('updateCategory', () => {
    it('should return error when user is not authenticated', async () => {
      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: new Error('Not authenticated'),
      });

      const result = await updateCategory('cat-1', { name: 'Updated' });

      expect(result.error).toBeInstanceOf(Error);
    });
  });

  describe('deleteCategory', () => {
    it('should return error when user is not authenticated', async () => {
      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: new Error('Not authenticated'),
      });

      const result = await deleteCategory('cat-1');

      expect(result.error).toBeInstanceOf(Error);
    });
  });

  describe('deleteCategory writes', () => {
    it('deletes in one statement and leaves clearing habits to the database', async () => {
      mockSupabase.auth.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null });

      await deleteCategory('cat-1');

      expect(mockSupabase.from.mock.calls).toEqual([['categories']]);
      expect(mockSupabase.update).not.toHaveBeenCalled();
      expect(mockSupabase.delete).toHaveBeenCalledTimes(1);
    });
  });

  describe('getCategories', () => {
    it('should return error when user is not authenticated', async () => {
      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: new Error('Not authenticated'),
      });

      const result = await getCategories();

      expect(result.error).toBeInstanceOf(Error);
    });

    it('should return categories when authenticated', async () => {
      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: { id: 'user-1' } },
        error: null,
      });
      mockSupabase.order.mockResolvedValue({
        data: [{ id: 'cat-1', name: 'Health' }],
        error: null,
      });

      await getCategories();

      expect(mockSupabase.from).toHaveBeenCalledWith('categories');
    });
  });

  describe('getCategoryById', () => {
    it('should return error when user is not authenticated', async () => {
      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: new Error('Not authenticated'),
      });

      const result = await getCategoryById('cat-1');

      expect(result.error).toBeInstanceOf(Error);
    });
  });

  describe('createDefaultCategories', () => {
    it('should return error when user is not authenticated', async () => {
      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: null },
        error: new Error('Not authenticated'),
      });

      const result = await createDefaultCategories();

      expect(result.error).toBeInstanceOf(Error);
    });

    it('should not create categories if user already has some', async () => {
      mockSupabase.auth.getUser.mockResolvedValue({
        data: { user: { id: 'user-1' } },
        error: null,
      });
      mockSupabase.limit.mockResolvedValue({
        data: [{ id: 'existing-cat' }],
        error: null,
      });

      const result = await createDefaultCategories();

      expect(result.error).toBeNull();
    });
  });
});
