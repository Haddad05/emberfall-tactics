// audio.js — fully procedural WebAudio for EMBERFALL TACTICS: no audio files.
// A low ember-drone ambient bed (detuned saws through a slow filter + wind noise)
// and one-shot synth SFX for swings, hits, fire, healing, death and victory.

let ctx = null, master = null, muted = false, ambientStarted = false;

/** Create the context on first user gesture (browser autoplay rules). */
export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
  startAmbient();
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}
export const isMuted = () => muted;

/** Ambient bed: two detuned saw drones on D2/A2, slow filter LFO, filtered
 *  noise wind, and sparse ember crackles scheduled at random. */
function startAmbient() {
  if (ambientStarted || !ctx) return;
  ambientStarted = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass'; filter.frequency.value = 320; filter.Q.value = 2;
  const gain = ctx.createGain(); gain.gain.value = 0.05;
  filter.connect(gain); gain.connect(master);
  for (const [freq, detune] of [[73.4, 0], [110, 4], [146.8, -3]]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth'; osc.frequency.value = freq; osc.detune.value = detune;
    osc.connect(filter); osc.start();
  }
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain(); lfoGain.gain.value = 140;
  lfo.connect(lfoGain); lfoGain.connect(filter.frequency); lfo.start();
  // Wind: looping white noise through a bandpass that wanders.
  const noise = noiseSource(2);
  const windFilter = ctx.createBiquadFilter();
  windFilter.type = 'bandpass'; windFilter.frequency.value = 500; windFilter.Q.value = 0.6;
  const windGain = ctx.createGain(); windGain.gain.value = 0.012;
  noise.connect(windFilter); windFilter.connect(windGain); windGain.connect(master);
  noise.start();
  const windLfo = ctx.createOscillator(); windLfo.frequency.value = 0.11;
  const windLfoGain = ctx.createGain(); windLfoGain.gain.value = 220;
  windLfo.connect(windLfoGain); windLfoGain.connect(windFilter.frequency); windLfo.start();
  // Ember crackles.
  const crackle = () => {
    if (!ctx) return;
    blip(1200 + Math.random() * 2400, 0.03, 'square', 0.015);
    setTimeout(crackle, 300 + Math.random() * 1800);
  };
  setTimeout(crackle, 800);
}

function noiseSource(seconds) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer; src.loop = true;
  return src;
}

function tone(freq, dur, type = 'sine', vol = 0.15, slideTo = null, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator(), gain = ctx.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain); gain.connect(master);
  osc.start(t); osc.stop(t + dur + 0.02);
}

function noiseBurst(dur, filterFreq, vol = 0.2, type = 'lowpass', delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const src = noiseSource(Math.max(0.1, dur));
  src.loop = false;
  const filter = ctx.createBiquadFilter();
  filter.type = type; filter.frequency.value = filterFreq;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter); filter.connect(gain); gain.connect(master);
  src.start(t); src.stop(t + dur + 0.02);
}

function blip(freq, dur, type, vol) { tone(freq, dur, type, vol); }

/** Named SFX used by the renderer when it drains engine events. */
export const sfx = {
  select: () => tone(660, 0.07, 'triangle', 0.08),
  move: () => noiseBurst(0.12, 700, 0.05),
  swing: () => noiseBurst(0.16, 2400, 0.12, 'bandpass'),
  shoot: () => { tone(900, 0.18, 'sawtooth', 0.05, 300); noiseBurst(0.1, 3000, 0.06, 'highpass'); },
  hit: () => { noiseBurst(0.14, 900, 0.22); tone(140, 0.16, 'sine', 0.22, 60); },
  crit: () => { noiseBurst(0.2, 1600, 0.28); tone(220, 0.25, 'square', 0.14, 55); tone(1320, 0.12, 'triangle', 0.1); },
  miss: () => noiseBurst(0.18, 3200, 0.07, 'bandpass'),
  fire: () => { noiseBurst(0.55, 600, 0.3); tone(90, 0.5, 'sine', 0.28, 40); },
  heal: () => { tone(523, 0.3, 'sine', 0.1); tone(659, 0.35, 'sine', 0.1, null, 0.09); tone(784, 0.45, 'sine', 0.1, null, 0.18); },
  shield: () => tone(392, 0.35, 'triangle', 0.12, 587),
  death: () => { tone(330, 0.7, 'sawtooth', 0.1, 55); noiseBurst(0.5, 500, 0.16); },
  ember: () => { tone(880, 0.6, 'sine', 0.09, 1760); noiseBurst(0.4, 1200, 0.1); },
  kindle: () => { noiseBurst(0.7, 800, 0.34); tone(65, 0.7, 'sine', 0.32, 32); tone(1046, 0.5, 'triangle', 0.1, 2093, 0.05); },
  levelup: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.35, 'triangle', 0.12, null, i * 0.1)),
  victory: () => [392, 523, 659, 784, 1046].forEach((f, i) => tone(f, 0.6, 'triangle', 0.14, null, i * 0.16)),
  defeat: () => [392, 370, 349, 311].forEach((f, i) => tone(f, 0.8, 'sawtooth', 0.07, null, i * 0.3)),
  click: () => tone(520, 0.05, 'triangle', 0.07),
  turn: () => tone(440, 0.12, 'triangle', 0.08, 660),
};
