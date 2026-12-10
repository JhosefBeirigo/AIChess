// Sons curtos sintetizados (Web Audio): sem arquivos para baixar, funcionam offline.
import { getPrefs } from './prefs';

export type SoundKind = 'move' | 'capture' | 'correct' | 'wrong';

let ctx: AudioContext | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;

function audio(): AudioContext | null {
  if (!getPrefs().sound || typeof AudioContext === 'undefined') return null;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  // libera o áudio do sistema depois de alguns segundos sem som (bateria no celular)
  clearTimeout(idle);
  idle = setTimeout(() => ctx?.suspend().catch(() => {}), 3000);
  return ctx;
}

/** Batida de madeira: ruído curto filtrado (lance e captura). */
function knock(a: AudioContext, freq: number, gain: number, dur: number) {
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 1.2;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start();
}

/** Notas simples (acerto e erro). */
function tone(a: AudioContext, notes: [number, number][], type: OscillatorType, gain: number) {
  let t = a.currentTime;
  for (const [freq, dur] of notes) {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
    t += dur * 0.8;
  }
}

export function playSound(kind: SoundKind) {
  const a = audio();
  if (!a) return;
  try {
    if (kind === 'move') knock(a, 1800, 0.9, 0.05);
    else if (kind === 'capture') knock(a, 1100, 1.4, 0.09);
    else if (kind === 'correct') tone(a, [[660, 0.12], [990, 0.22]], 'sine', 0.18);
    else tone(a, [[220, 0.18], [196, 0.25]], 'triangle', 0.2);
  } catch {
    /* som é opcional */
  }
}
