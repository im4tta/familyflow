import type { Memory, MemoryInput } from '@shared/schemas';
import { request } from './api';

export interface MemoriesDoc {
  memories: Memory[];
}

export const fetchMemories = () => request<MemoriesDoc>('GET', '/memories');
export const saveMemory = (m: MemoryInput) => request<MemoriesDoc>('PUT', `/memories/${encodeURIComponent(m.id)}`, m);
export const deleteMemory = (id: string) => request<MemoriesDoc>('DELETE', `/memories/${encodeURIComponent(id)}`);
/** Where a memory's photo or a policy's file is served from. */
export const attachmentUrl = (id: string) => `/api/attachment/${encodeURIComponent(id)}`;
