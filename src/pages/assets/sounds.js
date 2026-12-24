// Interface sounds, made on the fly so there are no audio files to ship.
// Each note: [start (s), length (s), from (Hz), to (Hz), wave, loudness]. "noise" is a short burst.
export const PACKS = {
  soft: ['Soft', {
    open: [[0, 0.09, 520, 780, 'sine', 0.5]], close: [[0, 0.09, 700, 420, 'sine', 0.5]], switch: [[0, 0.04, 620, 620, 'sine', 0.3]],
    key: [[0, 0.02, 900, 700, 'sine', 0.18]], done: [[0, 0.14, 660, 660, 'sine', 0.5], [0.12, 0.22, 880, 880, 'sine', 0.5]],
  }],
  arcade: ['Arcade', {
    open: [[0, 0.05, 440, 440, 'square', 0.25], [0.05, 0.08, 880, 880, 'square', 0.25]], close: [[0, 0.14, 660, 110, 'square', 0.25]], switch: [[0, 0.03, 990, 990, 'square', 0.16]],
    key: [[0, 0.02, 1400, 1100, 'square', 0.08]], done: [[0, 0.07, 523, 523, 'square', 0.25], [0.07, 0.07, 659, 659, 'square', 0.25], [0.14, 0.07, 784, 784, 'square', 0.25], [0.21, 0.18, 1047, 1047, 'square', 0.25]],
  }],
  typewriter: ['Typewriter', {
    open: [[0, 0.05, 0, 0, 'noise', 0.6], [0.06, 0.03, 0, 0, 'noise', 0.35]], close: [[0, 0.07, 0, 0, 'noise', 0.5]], switch: [[0, 0.025, 0, 0, 'noise', 0.35]],
    key: [[0, 0.022, 0, 0, 'noise', 0.5]], done: [[0, 0.7, 2100, 2100, 'sine', 0.35]],
  }],
  marimba: ['Marimba', {
    open: [[0, 0.18, 392, 392, 'triangle', 0.6], [0.07, 0.22, 587, 587, 'triangle', 0.6]], close: [[0, 0.18, 587, 587, 'triangle', 0.6], [0.07, 0.22, 392, 392, 'triangle', 0.6]], switch: [[0, 0.12, 494, 494, 'triangle', 0.4]],
    key: [[0, 0.05, 784, 784, 'triangle', 0.2]], done: [[0, 0.2, 392, 392, 'triangle', 0.6], [0.1, 0.2, 494, 494, 'triangle', 0.6], [0.2, 0.35, 784, 784, 'triangle', 0.6]],
  }],
  drops: ['Water drops', {
    open: [[0, 0.1, 380, 1300, 'sine', 0.45]], close: [[0, 0.1, 1200, 300, 'sine', 0.45]], switch: [[0, 0.05, 700, 1200, 'sine', 0.3]],
    key: [[0, 0.03, 900, 1500, 'sine', 0.15]], done: [[0, 0.1, 400, 1300, 'sine', 0.45], [0.13, 0.1, 600, 1700, 'sine', 0.45]],
  }],
};

let ctx;
let noise;

export function play(pack, name, volume = 35) {
  const notes = PACKS[pack]?.[1][name];
  if (!notes || !volume) return;
  ctx ||= new AudioContext();
  if (ctx.state === 'suspended') ctx.resume();
  if (!noise) {
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  for (const [at, length, from, to, wave, loud] of notes) {
    const start = ctx.currentTime + at;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime((loud * volume) / 100, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    gain.connect(ctx.destination);
    let source;
    if (wave === 'noise') {
      source = new AudioBufferSourceNode(ctx, { buffer: noise });
      const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 2400, Q: 0.8 });
      source.connect(filter).connect(gain);
      source.start(start, Math.random() * 0.5);
    } else {
      source = new OscillatorNode(ctx, { type: wave, frequency: from });
      source.frequency.setValueAtTime(from, start);
      source.frequency.exponentialRampToValueAtTime(to, start + length);
      source.connect(gain);
      source.start(start);
    }
    source.stop(start + length);
  }
}
