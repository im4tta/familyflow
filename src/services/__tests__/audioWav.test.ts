import { describe, expect, it } from 'vitest';
import { encodeWav, MAX_VOICE_SECONDS, toBase64, VOICE_RATE, wavSeconds } from '../audioWav';

const text = (bytes: Uint8Array, from: number, length: number) => String.fromCharCode(...bytes.subarray(from, from + length));

describe('voice notes as WAV', () => {
  it('writes a header the AI can read: one channel of 16-bit samples at 16 kHz', () => {
    const wav = encodeWav(new Float32Array(1600));
    const view = new DataView(wav.buffer);
    expect([text(wav, 0, 4), text(wav, 8, 4), text(wav, 12, 4), text(wav, 36, 4)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(view.getUint32(4, true)).toBe(wav.length - 8);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getUint32(24, true)).toBe(VOICE_RATE);
    expect(view.getUint32(28, true)).toBe(VOICE_RATE * 2);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(3200);
    expect(wav.length).toBe(44 + 3200);
  });

  it('turns samples into 16-bit numbers, and clips what is louder than it can hold', () => {
    const wav = encodeWav(new Float32Array([0, 0.5, -0.5, 1, -1, 3, -3]));
    const view = new DataView(wav.buffer);
    const samples = Array.from({ length: 7 }, (_, i) => view.getInt16(44 + i * 2, true));
    expect(samples).toEqual([0, 16383, -16384, 32767, -32768, 32767, -32768]);
  });

  it('knows how long it plays: the most the app records is about 1.4 MB', () => {
    expect(wavSeconds(encodeWav(new Float32Array(VOICE_RATE * 3)))).toBe(3);
    const longest = encodeWav(new Float32Array(VOICE_RATE * MAX_VOICE_SECONDS));
    expect(longest.length).toBeLessThan(1_500_000);
    expect(wavSeconds(longest)).toBe(MAX_VOICE_SECONDS);
  });

  it('turns a megabyte into base64 without choking, and back again', () => {
    const bytes = new Uint8Array(1_400_000).map((_, i) => (i * 31) % 256);
    const encoded = toBase64(bytes);
    expect(encoded).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))).toEqual(bytes);
  });
});
