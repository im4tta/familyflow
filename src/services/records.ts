import type { CollectionName, RecordsDoc, RecordTypes } from '@shared/records';
import { request } from './api';

/** A file kept with an assignment or a document. */
interface RecordFile {
  id: string;
  name: string;
  mime: string;
  size: number;
}

const one = (collection: CollectionName, id: string) => `/records/${collection}/${encodeURIComponent(id)}`;

/** Several kinds of records at once, for one child (or all of them). */
export const fetchRecords = (names: readonly CollectionName[], childId?: string) =>
  request<RecordsDoc>('GET', `/records?c=${names.join(',')}${childId ? `&child=${encodeURIComponent(childId)}` : ''}`);

export const saveRecord = <K extends CollectionName>(collection: K, record: RecordTypes[K]) =>
  request<{ record: RecordTypes[K] }>('PUT', one(collection, record.id), record);

export const deleteRecord = (collection: CollectionName, id: string) => request<{ ok: true }>('DELETE', one(collection, id));

export const fetchRecordFiles = (collection: CollectionName, id: string) => request<{ files: RecordFile[] }>('GET', `${one(collection, id)}/files`);

export const attachRecordFile = <K extends CollectionName>(collection: K, id: string, name: string, dataUrl: string) =>
  request<{ record: RecordTypes[K]; file: RecordFile }>('POST', `${one(collection, id)}/files`, { name, dataUrl });

export const detachRecordFile = <K extends CollectionName>(collection: K, id: string, fileId: string) =>
  request<{ record: RecordTypes[K] }>('DELETE', `${one(collection, id)}/files/${encodeURIComponent(fileId)}`);
