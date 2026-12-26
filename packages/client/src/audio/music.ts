import { adsr, bell, buf, expDecay, highpass, lowpass, mix, noiseBurst, osc, softClip, SR } from './synth';

// Sixteenth-note grid. Keep the old Am / F / C / G changes and bell colours.
const STEP = 60 / 112 / 4;
const ROOTS = [45, 41, 48, 43];
const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

// Palm-muted fifths: a sharp pick, two strings bending into pitch, then a
// driven amp and a dark cabinet. Shape the release *after* the distortion.
function fuzz(note: number, steps: number): Float32Array {
  const len = steps * STEP, f = hz(note);
  const string = (ratio: number) => osc(len, t => f * ratio * (1 + 0.035 * Math.exp(-65 * t)), 'saw', expDecay(4));
  const amp = softClip(mix(string(1), [string(1.503), 0.64], [noiseBurst(0.02, expDecay(160)), 0.55]), 3.8);
  const cab = lowpass(lowpass(highpass(amp, 92), 2450), 3200);
  const env = adsr(0.002, 0.045, 0.69, 0.045, len);
  for (let i = 0; i < cab.length; i++) cab[i]! *= env(i / SR);
  return cab;
}

function score(match: boolean): [Float32Array, Float32Array] {
  const bars = match ? 16 : 8;
  const left = buf(bars * 16 * STEP), right = buf(bars * 16 * STEP);
  // Cache one-shots per render, not per hit. No note scheduling on game frames.
  const bank = new Map<string, Float32Array>();
  function sample(key: string, make: () => Float32Array) {
    if (!bank.has(key)) bank.set(key, make());
    return bank.get(key)!;
  }
  function play(sound: Float32Array, step: number, gain: number, pan = 0, late = 0) {
    const swing = step % 2 === 1 ? 0.014 : 0;
    let j = Math.round((step * STEP + swing + late) * SR) % left.length;
    // Wrap long releases and delay taps across the loop point.
    for (const x of sound) {
      left[j]! += x * gain * (1 - pan);
      right[j]! += x * gain * (1 + pan);
      if (++j === left.length) j = 0;
    }
  }

  const kick = softClip(mix(
    osc(0.42, t => 49 + 135 * Math.exp(-32 * t), 'sine', expDecay(10)),
    [noiseBurst(0.012, expDecay(260)), 0.28],
  ), 1.8);
  const snare = softClip(mix(
    osc(0.22, t => 178 + 90 * Math.exp(-55 * t), 'sine', expDecay(21)),
    [highpass(noiseBurst(0.32, expDecay(16)), 1050), 1.3],
    [lowpass(noiseBurst(0.26, expDecay(22)), 4200), 0.8, 0.014],
  ), 1.65);
  const hat = highpass(noiseBurst(0.09, expDecay(58)), 6800);
  const open = highpass(noiseBurst(0.38, expDecay(12)), 5400);

  for (let bar = 0; bar < bars; bar++) {
    const at = bar * 16, root = ROOTS[Math.floor(bar / 2) % 4]!;
    const chord = [root, root + (root === 45 ? 3 : 4), root + 7];
    const answer = bar % 2 === 1;
    const breakdown = match && (bar === 8 || bar === 9);
    const fill = bar % 4 === 3;
    const drums = match ? 1 : 0.52;
    const kicks = match ? (answer ? [0, 3, 7, 10] : [0, 6, 9, 11]) : [0, 10];
    for (const k of kicks) play(kick, at + k, drums * (k ? 0.44 : 0.56));
    for (const k of match ? [4, 12] : [8]) play(snare, at + k, drums * 0.43, 0, 0.012);
    if (match) {
      play(snare, at + (answer ? 6 : 15), 0.09, -0.22);
      if (fill) for (const k of [13, 14, 15]) play(snare, at + k, 0.13 + (k - 13) * 0.08, 0.2);
    }
    for (let k = 0; k < 16; k += match ? 2 : 4) {
      play(k === 14 && answer ? open : hat, at + k, drums * (k % 4 ? 0.16 : 0.095), 0.32);
    }

    // The bass answers the clipped chord stabs; leave beat two clear for the crack.
    const riff = answer ? [0, 3, 7, 10, 14] : [0, 2, 6, 9, 11];
    const notes = answer ? [root, root + 12, chord[1]!, root, root + 7] : [root, root, root + 7, root + 12, root];
    riff.forEach((k, i) => {
      if (!match && i % 2) return;
      const n = notes[i]!, length = i === 0 || i === 3 ? 2 : 1;
      const bass = sample(`bass/${n}/${length}`, () => {
        const len = STEP * length, env = adsr(0.006, 0.045, 0.75, 0.04, len);
        return lowpass(mix(osc(len, () => hz(n - 12), 'sine', env), [osc(len, () => hz(n), 'saw', env), 0.65]), 540);
      });
      play(bass, at + k, match ? 0.31 : 0.22);
      if (breakdown || (fill && k > 10) || (!match && !answer)) return;
      const guitar = sample(`fuzz/${n}/${length}`, () => fuzz(n, length));
      play(guitar, at + k, match ? 0.26 : 0.115, -0.32);
      play(guitar, at + k, match ? 0.105 : 0.055, 0.75, 0.023);
    });

    if (!match || breakdown || bar >= 12) {
      for (const n of chord) {
        const pad = sample(`pad/${n}`, () => osc(18 * STEP, () => hz(n + 12) * 1.003, 'tri', adsr(0.28, 0.3, 0.72, 0.55, 18 * STEP)));
        play(pad, at, match ? 0.052 : 0.09, n === root ? -0.35 : 0.23);
      }
    }
    const steps = match && !breakdown ? (answer ? [1, 5, 8, 13, 15] : [5, 8, 13]) : [2, 7, 12];
    steps.forEach((k, i) => {
      const n = chord[(i + (answer ? 2 : 0)) % 3]! + 24;
      const lead = sample(`lead/${n}`, () => match
        ? lowpass(osc(0.19, () => hz(n), 'square', adsr(0.004, 0.05, 0.26, 0.095, 0.19)), 1900)
        : bell(1.4, hz(n), 4));
      const pan = i % 2 ? -0.48 : 0.48;
      play(lead, at + k, match ? 0.089 : 0.077, pan);
      play(lead, at + k + 3, 0.029, -pan);
    });
  }
  // Same transfer curve on both sides so panning survives loud hits.
  for (const channel of [left, right]) {
    for (let i = 0; i < channel.length; i++) {
      const x = channel[i]!;
      // A 1 ms edge ramp also covers noise transients at the downbeat.
      const edge = Math.min(1, i / 44, (channel.length - 1 - i) / 44);
      channel[i] = edge * 0.84 * x / (0.72 + Math.abs(x));
    }
  }
  return [left, right];
}

export const renderMatchMusic = () => score(true);
export const renderMenuMusic = () => score(false);
