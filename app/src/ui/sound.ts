// Sons curtos sintetizados (Web Audio): sem arquivos para baixar, funcionam offline.
// Estilo "madeira" (padrão): batidas de peça de madeira no tabuleiro, no espírito dos sites de xadrez
// (não são cópias de sons de terceiros). Estilo "simples": os sons da versão anterior, mais discretos.
import { getPrefs } from './prefs';

export type SoundKind = 'move' | 'capture' | 'check' | 'correct' | 'wrong';

let ctx: AudioContext | null = null;
let idle: ReturnType<typeof setTimeout> | undefined;
let noise: AudioBuffer | null = null;
let master: { a: AudioContext; node: AudioNode } | null = null;

/** Saída comum com limitador: sons sobrepostos (lance + resposta) não distorcem. */
function out(a: AudioContext): AudioNode {
  if (master?.a === a) return master.node;
  const comp = a.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 6;
  comp.ratio.value = 12;
  comp.attack.value = 0.001;
  comp.release.value = 0.1;
  const g = a.createGain();
  g.gain.value = 1.25; // compensa a compressão, com folga abaixo de 0 dBFS
  comp.connect(g).connect(a.destination);
  master = { a, node: comp };
  return comp;
}

function audio(): AudioContext | null {
  if (!getPrefs().sound || typeof AudioContext === 'undefined') return null;
  try {
    ctx ??= new AudioContext();
  } catch {
    return null; // navegador recusou criar o contexto: segue sem som
  }
  // sempre retoma: uma suspensão em andamento ainda mostra 'running' e engoliria o som
  ctx.resume().catch(() => {});
  // libera o áudio do sistema depois de alguns segundos sem som (bateria no celular)
  clearTimeout(idle);
  idle = setTimeout(() => ctx?.suspend().catch(() => {}), 3000);
  return ctx;
}

function whiteNoise(a: AudioContext): AudioBuffer {
  if (noise && noise.sampleRate === a.sampleRate) return noise;
  const len = Math.floor(a.sampleRate * 0.2);
  noise = a.createBuffer(1, len, a.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return noise;
}

/** Envelope percussivo: ataque de 1 ms e queda exponencial. */
function env(a: AudioContext, t: number, peak: number, decay: number): GainNode {
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  return g;
}

/**
 * Batida de madeira: estalo curto (ruído filtrado) + corpo ressonante (dois parciais que caem rápido),
 * com leve queda de afinação, como a base da peça batendo no tabuleiro.
 */
function woodKnock(a: AudioContext, t: number, { body, gain, decay }: { body: number; gain: number; decay: number }) {
  const bus = a.createGain();
  bus.gain.value = gain / 1.1; // o limitador da saída segura os picos
  bus.connect(out(a));

  // estalo do contato
  const src = a.createBufferSource();
  src.buffer = whiteNoise(a);
  const bp = a.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = body * 4;
  bp.Q.value = 0.8;
  src.connect(bp).connect(env(a, t, 0.9, 0.018)).connect(bus);
  src.start(t);
  src.stop(t + 0.03);

  // corpo da madeira
  for (const [mult, amp] of [[1, 1], [2.3, 0.45], [3.9, 0.18]] as const) {
    const o = a.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(body * mult * 1.06, t);
    o.frequency.exponentialRampToValueAtTime(body * mult, t + 0.02);
    o.connect(env(a, t, amp, decay / mult ** 0.5)).connect(bus);
    o.start(t);
    o.stop(t + decay + 0.02);
  }
}

/** Sequência de notas com timbre de sino (acerto, erro, xeque). */
function bell(a: AudioContext, t: number, notes: [number, number][], type: OscillatorType, gain: number) {
  for (const [freq, at] of notes) {
    const o = a.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const o2 = a.createOscillator(); // parcial agudo para o brilho
    o2.type = 'sine';
    o2.frequency.value = freq * 2.76;
    const g = env(a, t + at, gain, 0.45);
    const g2 = env(a, t + at, gain * 0.25, 0.18);
    o.connect(g).connect(out(a));
    o2.connect(g2).connect(out(a));
    o.start(t + at);
    o2.start(t + at);
    o.stop(t + at + 0.5);
    o2.stop(t + at + 0.25);
  }
}

function wood(a: AudioContext, kind: SoundKind) {
  const t = a.currentTime + 0.005;
  if (kind === 'move') woodKnock(a, t, { body: 760, gain: 0.55, decay: 0.09 });
  else if (kind === 'capture') {
    // batida mais forte e grave, e um segundo toque curto (a peça capturada saindo)
    woodKnock(a, t, { body: 560, gain: 0.75, decay: 0.12 });
    woodKnock(a, t + 0.035, { body: 900, gain: 0.3, decay: 0.05 });
  } else if (kind === 'check') {
    woodKnock(a, t, { body: 760, gain: 0.5, decay: 0.09 });
    bell(a, t + 0.02, [[1320, 0]], 'triangle', 0.08);
  } else if (kind === 'correct') bell(a, t, [[784, 0], [1175, 0.09]], 'sine', 0.16);
  else bell(a, t, [[196, 0], [147, 0.11]], 'triangle', 0.22);
}

// ----- estilo "simples" (timbres da versão anterior, agora pelo mesmo limitador) -----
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
  src.connect(f).connect(g).connect(out(a));
  src.start();
}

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
    o.connect(g).connect(out(a));
    o.start(t);
    o.stop(t + dur + 0.02);
    t += dur * 0.8;
  }
}

function simple(a: AudioContext, kind: SoundKind) {
  if (kind === 'move' || kind === 'check') knock(a, 1800, 0.9, 0.05);
  else if (kind === 'capture') knock(a, 1100, 1.4, 0.09);
  else if (kind === 'correct') tone(a, [[660, 0.12], [990, 0.22]], 'sine', 0.18);
  else tone(a, [[220, 0.18], [196, 0.25]], 'triangle', 0.2);
}

export function playSound(kind: SoundKind) {
  const a = audio();
  if (!a) return;
  try {
    if (getPrefs().soundStyle === 'simple') simple(a, kind);
    else wood(a, kind);
  } catch {
    /* som é opcional */
  }
}
