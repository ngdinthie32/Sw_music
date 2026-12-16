/**
 * SW Music — Real-time Karaoke Pitch-Shift & Stereo Vocal-Cut AudioWorkletProcessor
 *
 * Runs exclusively on the Web Audio rendering thread (128-frame render quanta).
 * - Dual-tap Hann-windowed rotating delay line with 4-point Catmull-Rom cubic Hermite
 *   interpolation shifts pitch across [-6, +6] semitones while preserving original tempo.
 * - Optional stereo Mid-Side center vocal reduction (`vocalCut` in [0, 1]) with < 135 Hz
 *   bass preservation; automatically preserves mono signals untouched.
 * - True bit-transparent bypass when `semitones === 0 && vocalCut === 0` while keeping
 *   the circular delay line warm so engaging pitch shift produces zero startup clicks.
 */

const RING_SIZE = 8192;
const RING_MASK = RING_SIZE - 1;
const MIN_DELAY_SAMPLES = 8;
const TWO_PI = Math.PI * 2;

function clamp(val, min, max) {
  if (!Number.isFinite(val)) return 0;
  return val < min ? min : val > max ? max : val;
}

/**
 * 4-point Catmull-Rom cubic Hermite fractional delay read from a power-of-2 ring buffer.
 */
function readCubicRing(ring, writePos, delaySamples) {
  const readPos = writePos - delaySamples;
  const baseFloor = Math.floor(readPos);
  const frac = readPos - baseFloor;

  const i0 = (baseFloor - 1) & RING_MASK;
  const i1 = baseFloor & RING_MASK;
  const i2 = (baseFloor + 1) & RING_MASK;
  const i3 = (baseFloor + 2) & RING_MASK;

  const y0 = ring[i0];
  const y1 = ring[i1];
  const y2 = ring[i2];
  const y3 = ring[i3];

  const c0 = y1;
  const c1 = 0.5 * (y2 - y0);
  const c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
  const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);

  return ((c3 * frac + c2) * frac + c1) * frac + c0;
}

class SwKaraokePitchProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'semitones',
        defaultValue: 0,
        minValue: -6,
        maxValue: 6,
        automationRate: 'k-rate',
      },
      {
        name: 'vocalCut',
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate',
      },
      {
        name: 'bypass',
        defaultValue: 1,
        minValue: 0,
        maxValue: 1,
        automationRate: 'k-rate',
      },
    ];
  }

  constructor() {
    super();
    const sr = typeof sampleRate === 'number' && sampleRate > 0 ? sampleRate : 48000;
    // ~38 ms overlap grain balances bass fundamental stability and crisp vocal transients
    this.grainSize = Math.max(512, Math.min(4096, Math.round(sr * 0.038)));
    this.smoothAlpha = 1 - Math.exp(-1 / (sr * 0.014));
    this.bassLpAlpha = 1 - Math.exp((-TWO_PI * 135) / sr);

    this.rings = [new Float32Array(RING_SIZE), new Float32Array(RING_SIZE)];
    this.writePos = 0;
    this.phase = 0;
    this.bassLpState = 0;

    this.msgSemitones = null;
    this.msgVocalCut = null;
    this.msgBypass = null;

    this.smoothedSemitones = 0;
    this.smoothedVocalCut = 0;

    this.port.onmessage = (event) => {
      const data = event && event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'reset') {
        for (let c = 0; c < this.rings.length; c += 1) {
          this.rings[c].fill(0);
        }
        this.writePos = 0;
        this.phase = 0;
        this.bassLpState = 0;
        return;
      }
      if (data.type === 'set-params') {
        if (typeof data.semitones === 'number') {
          this.msgSemitones = clamp(data.semitones, -6, 6);
        }
        if (typeof data.vocalCut === 'number') {
          this.msgVocalCut = clamp(data.vocalCut, 0, 1);
        }
        if (typeof data.bypass === 'boolean' || typeof data.bypass === 'number') {
          this.msgBypass = Boolean(data.bypass);
        }
      }
    };
  }

  ensureRings(channelCount) {
    while (this.rings.length < channelCount) {
      this.rings.push(new Float32Array(RING_SIZE));
    }
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) {
      return true;
    }

    const outChannels = output.length;
    const frames = output[0].length;

    if (!input || input.length === 0 || input[0].length === 0) {
      for (let ch = 0; ch < outChannels; ch += 1) {
        output[ch].fill(0);
      }
      return true;
    }

    const inChannels = input.length;
    const isStereoInput = inChannels >= 2;
    this.ensureRings(outChannels);

    const paramSemitones = parameters.semitones[0];
    const paramVocalCut = parameters.vocalCut[0];
    const paramBypass = parameters.bypass[0] >= 0.5;

    const targetSemitones = clamp(
      this.msgSemitones !== null ? this.msgSemitones : paramSemitones,
      -6,
      6,
    );
    const targetVocalCut = clamp(
      this.msgVocalCut !== null ? this.msgVocalCut : paramVocalCut,
      0,
      1,
    );
    const autoNeutral = Math.abs(targetSemitones) < 1e-4 && targetVocalCut < 1e-4;
    const requestedBypass = this.msgBypass !== null ? this.msgBypass : paramBypass;
    const shouldBypass =
      (requestedBypass && autoNeutral)
      || (autoNeutral && Math.abs(this.smoothedSemitones) < 1e-3 && this.smoothedVocalCut < 1e-3);

    if (shouldBypass) {
      this.smoothedSemitones = 0;
      this.smoothedVocalCut = 0;
      let wp = this.writePos;
      let lp = this.bassLpState;
      const lpAlpha = this.bassLpAlpha;

      for (let i = 0; i < frames; i += 1) {
        const s0 = input[0][i];
        const s1 = isStereoInput ? input[1][i] : s0;
        const mid = 0.5 * (s0 + s1);
        lp += lpAlpha * (mid - lp);

        for (let ch = 0; ch < outChannels; ch += 1) {
          const sample = ch < inChannels ? input[ch][i] : s0;
          this.rings[ch][wp] = sample;
          output[ch][i] = sample;
        }
        wp = (wp + 1) & RING_MASK;
      }

      this.writePos = wp;
      this.bassLpState = lp;
      return true;
    }

    const grainSize = this.grainSize;
    const smoothAlpha = this.smoothAlpha;
    const lpAlpha = this.bassLpAlpha;
    let wp = this.writePos;
    let phaseA = this.phase;
    let semitones = this.smoothedSemitones;
    let vocalCut = this.smoothedVocalCut;
    let bassLp = this.bassLpState;

    for (let i = 0; i < frames; i += 1) {
      semitones += smoothAlpha * (targetSemitones - semitones);
      vocalCut += smoothAlpha * (targetVocalCut - vocalCut);

      let inL = input[0][i];
      let inR = isStereoInput ? input[1][i] : inL;

      if (isStereoInput && vocalCut > 1e-4) {
        const mid = 0.5 * (inL + inR);
        const side = 0.5 * (inL - inR);
        bassLp += lpAlpha * (mid - bassLp);
        const vocalBand = mid - bassLp;
        const nextMid = bassLp + vocalBand * (1 - vocalCut);
        const sideBoost = 1 + 0.12 * vocalCut;
        inL = nextMid + side * sideBoost;
        inR = nextMid - side * sideBoost;
      } else {
        const mid = 0.5 * (inL + inR);
        bassLp += lpAlpha * (mid - bassLp);
      }

      // Write pre-processed samples into circular buffer before reading delayed taps
      this.rings[0][wp] = inL;
      if (outChannels >= 2) {
        this.rings[1][wp] = inR;
      }
      for (let ch = 2; ch < outChannels; ch += 1) {
        this.rings[ch][wp] = ch < inChannels ? input[ch][i] : inL;
      }

      const nextWp = (wp + 1) & RING_MASK;

      if (Math.abs(semitones) < 1e-4) {
        output[0][i] = inL;
        if (outChannels >= 2) output[1][i] = inR;
        for (let ch = 2; ch < outChannels; ch += 1) {
          output[ch][i] = this.rings[ch][wp];
        }
      } else {
        const ratio = Math.pow(2, semitones / 12);
        let phaseB = phaseA + 0.5;
        if (phaseB >= 1) phaseB -= 1;

        const delayA = MIN_DELAY_SAMPLES + phaseA * grainSize;
        const delayB = MIN_DELAY_SAMPLES + phaseB * grainSize;

        // Hann crossfade envelope: sin^2(pi * phiA) + sin^2(pi * phiB) === 1.0 with C1 zero-slope edges
        const winA = 0.5 * (1 - Math.cos(TWO_PI * phaseA));
        const winB = 1 - winA;

        for (let ch = 0; ch < outChannels; ch += 1) {
          const ring = this.rings[ch];
          const tapA = readCubicRing(ring, nextWp, delayA);
          const tapB = readCubicRing(ring, nextWp, delayB);
          let mixed = tapA * winA + tapB * winB;
          if (mixed > 1) mixed = 1;
          else if (mixed < -1) mixed = -1;
          output[ch][i] = mixed;
        }

        phaseA += (1 - ratio) / grainSize;
        phaseA -= Math.floor(phaseA);
      }

      wp = nextWp;
    }

    this.writePos = wp;
    this.phase = phaseA;
    this.smoothedSemitones = semitones;
    this.smoothedVocalCut = vocalCut;
    this.bassLpState = bassLp;

    return true;
  }
}

registerProcessor('sw-karaoke-pitch-processor', SwKaraokePitchProcessor);
