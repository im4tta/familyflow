import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDb } from '../api/_lib/db';
import handler from '../api/index';
import { memoryDb, mkReq, mkRes } from './helpers';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')) as {
  headers: { source: string; headers: { key: string; value: string }[] }[];
};
const everywhere = Object.fromEntries(config.headers.find((h) => h.source === '/(.*)')!.headers.map((h) => [h.key, h.value]));

describe('security headers (vercel.json)', () => {
  it('sets the transport and framing protections on every page', () => {
    expect(everywhere['Strict-Transport-Security']).toMatch(/max-age=\d{7,}/);
    expect(everywhere['X-Content-Type-Options']).toBe('nosniff');
    // Framing is decided by the CSP's frame-ancestors below (X-Frame-Options would block Telegram Web, which hosts the Mini App in a frame).
    expect(everywhere['X-Frame-Options']).toBeUndefined();
    expect(everywhere['Cross-Origin-Opener-Policy']).toBe('same-origin');
    expect(everywhere['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(everywhere['Permissions-Policy']).toContain('camera=()');
  });

  it('keeps share links (a delivery address) out of search engines', () => {
    const share = Object.fromEntries(config.headers.find((h) => h.source === '/s/(.*)')!.headers.map((h) => [h.key, h.value]));
    expect(share['X-Robots-Tag']).toBe('noindex, nofollow');
    // The address in a link's path is not sent to the maps apps it opens: other sites only ever get the origin.
    expect(everywhere['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
  });

  it('enforces a content security policy that forbids plugins, foreign framing, foreign scripts and base-tag tricks', () => {
    // Enforced since the whole app was walked through in a browser with it on: no violation on any screen, and the report's print button works.
    expect(everywhere['Content-Security-Policy-Report-Only']).toBeUndefined();
    const csp = everywhere['Content-Security-Policy'];
    expect(csp).toBeTruthy();
    const directive = (name: string) =>
      csp
        .split(';')
        .map((d) => d.trim())
        .find((d) => d.startsWith(`${name} `)) ?? '';
    expect(directive('default-src')).toBe("default-src 'self'");
    expect(directive('script-src')).toBe("script-src 'self'");
    expect(directive('object-src')).toBe("object-src 'none'");
    expect(directive('base-uri')).toBe("base-uri 'self'");
    // Only Telegram's own web clients may frame the app (the Mini App); the desktop and phone apps open it without a frame.
    expect(directive('frame-ancestors')).toBe('frame-ancestors https://web.telegram.org https://webk.telegram.org https://webz.telegram.org');
    expect(directive('form-action')).toBe("form-action 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-(inline|eval)/);
    expect(directive('report-uri')).toBe('report-uri /api/csp-report');
  });

  it('keeps API responses from being embedded by other sites', () => {
    const api = config.headers.find((h) => h.source === '/api/(.*)');
    expect(api?.headers).toContainEqual({ key: 'Cross-Origin-Resource-Policy', value: 'same-origin' });
  });
});

describe('CSP report endpoint', () => {
  beforeAll(() => {
    process.env.SESSION_SECRET = 'x'.repeat(48);
  });
  beforeEach(async () => {
    setDb(await memoryDb());
  });
  const report = async (body: unknown, headers: Record<string, string> = {}) => {
    const { res, out } = mkRes();
    await handler(mkReq({ method: 'POST', url: '/api/csp-report', body, headers: { origin: '', ...headers } }), res);
    return out;
  };

  it('takes a report without a sign-in or an origin, and only writes to the log', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = await report({
      'csp-report': { 'effective-directive': 'img-src', 'blocked-uri': 'https://x.example/a.png', 'document-uri': 'https://app/finance' },
    });
    expect(r.status).toBe(200);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('img-src blocked https://x.example/a.png on https://app/finance'));
    warn.mockRestore();
  });

  it('understands the newer reporting format and survives junk', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(
      (await report([{ type: 'csp-violation', body: { effectiveDirective: 'script-src', blockedURL: 'inline', documentURL: 'https://app/' } }])).status,
    ).toBe(200);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('script-src blocked inline'));
    expect((await report('not json')).status).toBe(200);
    expect((await report(null)).status).toBe(200);
    warn.mockRestore();
  });

  it('is limited per address', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await report({}, { 'x-forwarded-for': '192.0.2.77' })).status;
    expect(last).toBe(429);
    warn.mockRestore();
  });
});
