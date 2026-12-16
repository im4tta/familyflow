/**
 * Voice notes for Ask FamilyFlow. Browsers record in different formats (WebM in Chrome, MP4 in Safari, Ogg in Firefox) and the AI
 * is most reliable with plain WAV, so what was recorded is decoded, turned into one channel at 16 kHz (plenty for speech) and
 * written out as 16-bit WAV: 32 KB a second, so the 45 seconds the app allows are about 1.4 MB.
 */

export const VOICE_RATE = 16_000;
export const MAX_VOICE_SECONDS = 45;

const WAV_HEADER = 44;

/** One channel of samples (-1 to 1) as a 16-bit PCM WAV file. */
export const encodeWav = (samples: Float32Array, sampleRate: number = VOICE_RATE): Uint8Array => {
  const bytes = samples.length * 2;
  const out = new Uint8Array(WAV_HEADER + bytes);
  const view = new DataView(out.buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true); // size of this part
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // one channel
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // bytes a second
  view.setUint16(32, 2, true); // bytes a sample
  view.setUint16(34, 16, true); // bits a sample
  text(36, 'data');
  view.setUint32(40, bytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(WAV_HEADER + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return out;
};

/** How long a WAV made by `encodeWav` plays, in seconds. */
export const wavSeconds = (wav: Uint8Array, sampleRate: number = VOICE_RATE): number => Math.max(0, wav.length - WAV_HEADER) / (sampleRate * 2);

/** Base64 of the bytes (in pieces: spreading a megabyte into one function call overflows the stack). */
export const toBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

/** What the browser recorded, as base64 WAV, and how long it is. */
export const recordingToWav = async (recording: Blob): Promise<{ data: string; seconds: number }> => {
  const AudioContextClass = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const context = new AudioContextClass();
  try {
    const decoded = await context.decodeAudioData(await recording.arrayBuffer());
    // Rendering through a one-channel context at the target rate mixes down and resamples in one go.
    const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * VOICE_RATE)), VOICE_RATE);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const wav = encodeWav((await offline.startRendering()).getChannelData(0));
    return { data: toBase64(wav), seconds: wavSeconds(wav) };
  } finally {
    void context.close();
  }
};
