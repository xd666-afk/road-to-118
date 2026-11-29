import { useCallback, useEffect, useRef, useState } from 'react';
import type { ImpactKind } from './collisionEffects';
import { element } from '../data/elements';

const EFFECT_LEVEL = .43;
const MUSIC_LEVEL = .105;
const MUSIC_URL = `${import.meta.env.BASE_URL}assets/audio/quiet-orbit.wav`;

type Tone = readonly [delay: number, startHz: number, endHz: number, duration: number, gain: number, shape?: OscillatorType];
const impact: Tone[] = [[0, 276, 123, .084, .13, 'triangle'], [.006, 149, 76, .115, .072]];
const charge: Tone[] = [[0, 488, 227, .15, .125, 'triangle'], [.034, 208, 101, .17, .065]];
const effects: Record<ImpactKind | 'tab', Tone[]> = {
  pulse: impact,
  discovery: impact,
  echo: [[0, 324, 166, .104, .123, 'triangle'], [.08, 442, 229, .135, .074]],
  charged: charge,
  release: charge,
  tab: [[0, 523.25, 523.25, .076, .047], [.032, 659.25, 659.25, .071, .033]],
};

type Sound = keyof typeof effects | 'milestone' | 'variant';
const PENTATONIC = [0, 2, 4, 7, 9];

function elementTones(kind: Sound, z?: number): Tone[] {
  const step = z ? PENTATONIC[(z - 1) % PENTATONIC.length] : 0;
  const root = 261.63 * 2 ** (step / 12);
  if (kind === 'milestone' || kind === 'variant') {
    const intervals = kind === 'variant' ? [0, 7, 16] : [0, 4, 12];
    return intervals.map((interval, index) => {
      const hz = root * 2 ** (interval / 12);
      return [index * .082, hz, hz, .36, .085 - index * .012, index ? 'sine' : 'triangle'];
    });
  }
  if (!z || kind === 'tab') return effects[kind];
  const category = element(z).category;
  const airy = category === 'noble';
  const bright = category === 'nonmetal' || category === 'halogen' || category === 'metalloid';
  const fundamental = airy || bright ? root : root / 2;
  const lift = kind === 'charged' || kind === 'release' ? 2 : 1;
  const harmonic = airy ? 2 : bright ? 2 ** (7 / 12) : 2;
  return [
    [0, fundamental * lift, fundamental * lift, .09, .10, airy ? 'sine' : 'triangle'],
    [kind === 'echo' ? .065 : .009, fundamental * harmonic * lift, fundamental * harmonic * lift, airy ? .16 : .10, .045],
    ...(airy ? [[.025, fundamental * 2 ** (7 / 12) * lift, fundamental * 2 ** (7 / 12) * lift, .125, .028] as Tone] : []),
  ];
}

function playTone(context: AudioContext, output: AudioNode, now: number, [delay, from, to, duration, level, shape = 'sine']: Tone) {
  const start = now + delay;
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  oscillator.type = shape;
  oscillator.frequency.setValueAtTime(from, start);
  oscillator.frequency.exponentialRampToValueAtTime(to, start + duration);
  envelope.gain.setValueAtTime(.0001, start);
  envelope.gain.exponentialRampToValueAtTime(level, start + .008);
  envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
  oscillator.connect(envelope).connect(output);
  oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
  oscillator.start(start);
  oscillator.stop(start + duration);
}

export function useGameAudio(effectsEnabled: boolean, musicEnabled: boolean) {
  const runtime = useRef<{ context: AudioContext; effectsGain: GainNode } | null>(null);
  const musicBuffer = useRef<AudioBuffer | null>(null);
  const lastPlayed = useRef({ collision: -Infinity, tab: -Infinity, chime: -Infinity });
  const effectsAllowed = useRef(effectsEnabled);
  effectsAllowed.current = effectsEnabled;
  const [unlocked, setUnlocked] = useState(false);

  const ready = useCallback(async () => {
    if (document.hidden) return;
    try {
      if (!runtime.current) {
        const Audio = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Audio) return;
        const context = new Audio();
        const effectsGain = context.createGain();
        effectsGain.gain.value = EFFECT_LEVEL;
        effectsGain.connect(context.destination);
        runtime.current = { context, effectsGain };
      }
      const audio = runtime.current;
      if (audio.context.state !== 'running') await audio.context.resume();
      if (runtime.current === audio && !document.hidden) {
        setUnlocked(true);
        return audio;
      }
    } catch {
      // Some browser sessions do not grant access to audio output.
    }
  }, []);

  useEffect(() => {
    if (unlocked || (!effectsEnabled && !musicEnabled)) return;
    const activate = () => { void ready(); };
    window.addEventListener('pointerup', activate, true);
    window.addEventListener('click', activate, true);
    window.addEventListener('keydown', activate, true);
    return () => {
      window.removeEventListener('pointerup', activate, true);
      window.removeEventListener('click', activate, true);
      window.removeEventListener('keydown', activate, true);
    };
  }, [effectsEnabled, musicEnabled, ready, unlocked]);

  useEffect(() => {
    const visibility = () => {
      const audio = runtime.current;
      if (audio) void (document.hidden ? audio.context.suspend() : audio.context.resume()).catch(() => {});
    };
    document.addEventListener('visibilitychange', visibility);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      const audio = runtime.current;
      runtime.current = null;
      if (audio) void audio.context.close().catch(() => {});
    };
  }, []);

  useEffect(() => {
    const audio = runtime.current;
    if (audio) audio.effectsGain.gain.setTargetAtTime(effectsEnabled ? EFFECT_LEVEL : 0, audio.context.currentTime, .02);
  }, [effectsEnabled, unlocked]);

  useEffect(() => {
    const audio = runtime.current;
    if (!unlocked || !musicEnabled || !audio) return;
    const { context } = audio;
    const request = new AbortController();
    const level = context.createGain();
    level.gain.value = 0;
    level.connect(context.destination);
    let music: AudioBufferSourceNode | undefined;

    async function startMusic() {
      try {
        if (!musicBuffer.current) {
          const response = await fetch(MUSIC_URL, { signal: request.signal });
          if (!response.ok) return;
          musicBuffer.current = await context.decodeAudioData(await response.arrayBuffer());
        }
        if (request.signal.aborted) return;
        music = context.createBufferSource();
        music.buffer = musicBuffer.current;
        music.loop = true;
        music.connect(level);
        level.gain.setTargetAtTime(MUSIC_LEVEL, context.currentTime, .45);
        music.onended = () => { music?.disconnect(); level.disconnect(); };
        music.start();
      } catch {
        // Effects remain available if the music file cannot be played.
      }
    }
    void startMusic();
    return () => {
      request.abort();
      if (music && context.state === 'running') {
        const now = context.currentTime;
        level.gain.setTargetAtTime(0, now, .025);
        music.stop(now + .11);
      } else {
        music?.disconnect();
        level.disconnect();
      }
    };
  }, [musicEnabled, unlocked]);

  const play = useCallback((kind: Sound, z?: number) => {
    if (!effectsAllowed.current) return;
    void ready().then(audio => {
      if (!effectsAllowed.current || !audio || audio !== runtime.current || audio.context.state !== 'running') return;
      const group = kind === 'tab' ? 'tab' : kind === 'milestone' || kind === 'variant' ? 'chime' : 'collision';
      const now = audio.context.currentTime;
      if (now - lastPlayed.current[group] < (group === 'chime' ? .2 : .073)) return;
      lastPlayed.current[group] = now;
      for (const tone of elementTones(kind, z)) playTone(audio.context, audio.effectsGain, now, tone);
    });
  }, [ready]);

  return { play, unlock: ready };
}
