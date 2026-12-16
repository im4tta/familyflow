import { readArchive } from '@shared/backupFormat';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildFullBackup } from '../services/backup';

const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

/** A server holding two tables (one needing three pieces, one empty) and one file. */
const server = () => {
  const asked: string[] = [];
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url === '/api/export')
      return json({
        date: '2026-10-24',
        tables: [
          { name: 'expenses', chunk: 2, rows: 5 },
          { name: 'loans', chunk: 100, rows: 0 },
        ],
        files: [{ id: 'att-1', name: 'card.png', mime: 'image/png', size: png.length }],
      });
    const chunk = /^\/api\/export\/table\/expenses\?offset=(\d+)$/.exec(url);
    if (chunk) return json({ rows: [1, 2, 3, 4, 5].slice(Number(chunk[1]), Number(chunk[1]) + 2).map((n) => ({ id: `e${n}` })) });
    if (url === '/api/export/table/loans?offset=0') return json({ rows: [] });
    if (url === '/api/attachment/att-1') return new Response(png, { status: 200 });
    return new Response('nope', { status: 404 });
  });
  return asked;
};

describe('downloading everything from the browser', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for each table a piece at a time and each file once, and builds the same ZIP the server does', async () => {
    const asked = server();
    const seen: [number, number][] = [];
    const { bytes, fileName } = await buildFullBackup((done, total) => seen.push([done, total]));
    expect(fileName).toBe('familyflow-backup-2026-10-24.zip');
    expect(asked).toEqual([
      '/api/export',
      '/api/export/table/expenses?offset=0',
      '/api/export/table/expenses?offset=2',
      '/api/export/table/expenses?offset=4',
      '/api/export/table/loans?offset=0',
      '/api/attachment/att-1',
    ]);
    const back = readArchive(bytes);
    expect(back.tables.expenses).toEqual([{ id: 'e1' }, { id: 'e2' }, { id: 'e3' }, { id: 'e4' }, { id: 'e5' }]);
    expect(back.tables.loans).toEqual([]);
    expect([...back.files[0].bytes]).toEqual([...png]);
    // Progress goes from 1 to the total: three pieces of expenses, one of loans, one file.
    expect(seen.at(0)).toEqual([1, 5]);
    expect(seen.at(-1)).toEqual([5, 5]);
  });

  it('stops with the server’s message when something cannot be fetched, instead of saving a partial file', async () => {
    server();
    vi.stubGlobal('fetch', async (url: string) =>
      url === '/api/export'
        ? new Response(JSON.stringify({ error: 'Only an admin can use backups' }), { status: 403, headers: { 'content-type': 'application/json' } })
        : new Response('', { status: 500 }),
    );
    await expect(buildFullBackup()).rejects.toThrow('Only an admin can use backups');
  });
});
