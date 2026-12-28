import { threshold } from "../web/signal.mjs";

// Mean rotation per sample between values `lag` apart, in Hz. It is ambiguous beyond rate / 2 lag.
function rotation(samples, rate, lag) {
  let re = 0, im = 0;
  for (let i = lag; i < samples.length; ++i) {
    const a = samples[i - lag], b = samples[i];
    re += b.re * a.re + b.im * a.im;
    im += b.im * a.re - b.re * a.im;
  }
  return Math.atan2(im, re) * rate / (2 * Math.PI * lag);
}

function derotate(samples, rate, hertz, drift = 0) {
  return samples.map(({ re, im }, i) => {
    const t = i / rate;
    const phase = -2 * Math.PI * (hertz * t + drift * t * t / 2);
    const c = Math.cos(phase), s = Math.sin(phase);
    return { re: re * c - im * s, im: re * s + im * c };
  });
}

function frequency(samples, rate) {
  const coarse = rotation(samples, rate, 1);
  return coarse + rotation(derotate(samples, rate, coarse), rate, 20);
}

// The static path carries this receiver's oscillator. Read its frequency in the clear first and
// last second, then remove a constant offset and a linear drift. The person stays as sidebands.
export function removeOscillator(samples, rate) {
  const first = frequency(samples.slice(0, rate), rate);
  const flat = derotate(samples, rate, first);
  const drift = frequency(flat.slice(-rate), rate) / (samples.length / rate - 1);
  return derotate(flat, rate, -drift / 2, drift);
}

// The person's part: subtract a 250 ms moving mean, which follows the static path and slow fades.
function sidebands(samples, rate) {
  const half = Math.round(rate / 8);
  return samples.slice(half, -half).map(({ re, im }, i) => {
    let a = 0, b = 0;
    for (let j = i; j <= i + 2 * half; ++j) {
      a += samples[j].re / (2 * half + 1);
      b += samples[j].im / (2 * half + 1);
    }
    return { re: re - a, im: im - b };
  });
}

// Mean Doppler of the person's part, weighted by energy.
export function meanDoppler(samples, rate) {
  return rotation(sidebands(samples, rate), rate, 1);
}

// Doppler is positive before the closest path and negative after it. The running sum peaks between.
export function turn(samples, rate) {
  const s = sidebands(samples, rate);
  let sum = 0, most = -Infinity, at = 0;
  for (let i = 1; i < s.length; ++i) {
    sum += s[i].im * s[i - 1].re - s[i].re * s[i - 1].im;
    if (sum > most) [most, at] = [sum, i];
  }
  return at / rate + 1 / 8;
}

export function power(samples) {
  return samples.map(({ re, im }) => re * re + im * im);
}

// Time and depth of the deepest 250 ms mean, against the median of the trace.
export function dip(powers, rate) {
  const width = Math.round(rate / 4);
  const base = powers.toSorted((a, b) => a - b)[powers.length >> 1];
  let least = Infinity, at = 0;
  for (let i = 0; i + width <= powers.length; ++i) {
    let mean = 0;
    for (let j = i; j < i + width; ++j) mean += powers[j] / width;
    if (mean < least) [least, at] = [mean, i];
  }
  return { fade: 10 * Math.log10(base / least), time: (at + (width - 1) / 2) / rate };
}

// Direction from which receiver fades first. A shared fade has no order, so it returns 0.
export function dipOrder(powers, rate) {
  const [a, b] = powers.map(p => dip(p, rate));
  if (Math.min(a.fade, b.fade) < threshold || Math.abs(b.time - a.time) < 0.1) return 0;
  return Math.sign(b.time - a.time);
}
