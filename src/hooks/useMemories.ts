import type { MemoryInput } from '@shared/schemas';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '../components/Toast';
import { deleteMemory, fetchMemories, type MemoriesDoc, saveMemory } from '../services/memories';

const MEMORIES_KEY = ['memories'] as const;

export const useMemories = (enabled = true) => useQuery<MemoriesDoc>({ queryKey: MEMORIES_KEY, queryFn: fetchMemories, enabled, staleTime: 60_000 });

/** Adding, changing and removing memories. Each answers with the whole book, which replaces the cached copy. */
export const useMemoryActions = () => {
  const qc = useQueryClient();
  const accept = (doc: MemoriesDoc) => qc.setQueryData(MEMORIES_KEY, doc);
  const fail = (err: Error) => {
    toast(err.message, 'error');
    qc.invalidateQueries({ queryKey: MEMORIES_KEY });
  };
  return {
    save: useMutation({ mutationFn: (m: MemoryInput) => saveMemory(m), onSuccess: accept, onError: fail }),
    remove: useMutation({ mutationFn: (id: string) => deleteMemory(id), onSuccess: accept, onError: fail }),
  };
};
