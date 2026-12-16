import { useCallback, useEffect, useRef, useState } from 'react';
import { MAX_VOICE_SECONDS, recordingToWav } from '../services/audioWav';

export type VoiceClip = { data: string; seconds: number };
export type VoiceProblem = 'denied' | 'failed';

/** Whether this browser can record at all (it needs the microphone and MediaRecorder). */
export const canRecord = (): boolean => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

/**
 * Records a voice note from the microphone. `seconds` counts up while recording (null when not); stopping, or reaching the limit,
 * hands the finished clip to `onClip` as WAV. Cancelling throws the recording away. The microphone is let go of in every case.
 */
export const useVoiceRecorder = (onClip: (clip: VoiceClip) => void, onProblem: (problem: VoiceProblem) => void) => {
  const [seconds, setSeconds] = useState<number | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const keep = useRef(true);
  const callbacks = useRef({ onClip, onProblem });
  callbacks.current = { onClip, onProblem };

  const release = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    for (const track of stream.current?.getTracks() ?? []) track.stop();
    stream.current = null;
    recorder.current = null;
    setSeconds(null);
  }, []);

  const finish = useCallback((keepIt: boolean) => {
    keep.current = keepIt;
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  const start = useCallback(async () => {
    if (recorder.current) return;
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      callbacks.current.onProblem(e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'failed');
      return;
    }
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream.current);
    recorder.current = rec;
    keep.current = true;
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      const wanted = keep.current;
      const type = rec.mimeType;
      release();
      if (!wanted || !chunks.length) return;
      try {
        callbacks.current.onClip(await recordingToWav(new Blob(chunks, { type })));
      } catch {
        callbacks.current.onProblem('failed');
      }
    };
    rec.start();
    const began = Date.now();
    setSeconds(0);
    timer.current = setInterval(() => {
      const elapsed = (Date.now() - began) / 1000;
      setSeconds(Math.min(elapsed, MAX_VOICE_SECONDS));
      if (elapsed >= MAX_VOICE_SECONDS) finish(true);
    }, 250);
  }, [finish, release]);

  // Leaving the screen lets go of the microphone.
  useEffect(
    () => () => {
      keep.current = false;
      if (recorder.current?.state === 'recording') recorder.current.stop();
      else release();
    },
    [release],
  );

  return { seconds, start, stop: () => finish(true), cancel: () => finish(false) };
};
