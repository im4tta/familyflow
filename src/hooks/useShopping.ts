import type { ShoppingItem, Supply } from '@shared/shopping';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from '../components/Toast';
import { request } from '../services/api';

/**
 * Ticking an item bought (or putting it back) is the server's job: buying something added for a home supply also starts that supply's
 * next round. The answer refreshes the records, so the list and the supplies both show the result.
 */
export const useBought = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; bought: boolean }) =>
      request<{ item: ShoppingItem; supply?: Supply }>('POST', `/shopping/${encodeURIComponent(v.id)}/bought`, { bought: v.bought }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['records'] }),
    onError: (err: Error) => toast(err.message, 'error'),
  });
};
