// One complex LTE sync value per receiver every 5 ms, for a person walking past a doorway.
// Plan view in metres. The walk runs along x. The door receiver is at the origin.
export const rate = 200;
export const wavelength = 299792458 / 2.14e9;
export const receivers = [{ x: 0, y: 0 }, { x: 0.8, y: 0 }];
export const seconds = 6;

// mulberry32, then Box-Muller. The estimators never see the seed or the labels.
function random(seed) {
  const uniform = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
  return { uniform, normal };
}

// The channel at one receiver, relative to its direct path. No oscillator and no noise.
// Each ray is a plane wave from far away. Its angle is 0 when it lies in the door plane.
export function channel(person, receiver, rays, block) {
  const dx = person.x - receiver.x, dy = person.y - receiver.y;
  const range = Math.hypot(dx, dy);
  let re = 0, im = 0;
  for (const { angle, gain, phase } of rays) {
    const kx = Math.sin(angle), ky = -Math.cos(angle);
    const along = kx * dx + ky * dy;
    const across = kx * dy - ky * dx;
    const shadow = along < 0 ? block * Math.exp(-0.5 * (across / 0.3) ** 2) : 0;
    // A 1 m² scatterer has amplitude sqrt(1 / 4 pi) / range next to a unit ray.
    const scatter = 0.28 / range;
    const turned = phase - 2 * Math.PI * (range + along) / wavelength;
    re += gain * ((1 - shadow) * Math.cos(phase) + scatter * Math.cos(turned));
    im += gain * ((1 - shadow) * Math.sin(phase) + scatter * Math.sin(turned));
  }
  return { re, im };
}

// `direction` is +1 (in, towards +x) or -1 (out). Positive `offset` is on the tower's side.
// `echo` is the gain of a second ray that arrives from the mirrored angle.
export function trial(seed, { direction, offset = 1, angle = 0, echo = 0, snr = 25 }) {
  const { uniform, normal } = random(seed);
  const speed = 0.8 + 0.7 * uniform();
  const middle = seconds / 2 + 0.6 * (uniform() - 0.5);
  // An amplitude loss of 0.28 to 0.55 is 2.9 to 6.9 dB, close to the crossings in web/demo.mjs.
  const block = 0.28 + 0.27 * uniform();
  const noise = 10 ** (-snr / 20) / Math.SQRT2;
  const traces = receivers.map(receiver => {
    const rays = [{ angle, gain: 1, phase: 0 }, { angle: -angle, gain: echo, phase: 2 * Math.PI * uniform() }];
    // Free-running oscillator: up to 2 ppm offset, slow drift and a small phase walk.
    const hertz = (uniform() - 0.5) * 4e-6 * 2.14e9;
    const drift = (uniform() - 0.5) * 4;
    let walk = 2 * Math.PI * uniform();
    return Array.from({ length: seconds * rate }, (_, i) => {
      const t = i / rate;
      const h = channel({ x: direction * speed * (t - middle), y: offset }, receiver, rays, block);
      walk += 0.03 * normal();
      const phase = 2 * Math.PI * (hertz * t + drift * t * t / 2) + walk;
      const c = Math.cos(phase), s = Math.sin(phase);
      return { re: h.re * c - h.im * s + noise * normal(), im: h.re * s + h.im * c + noise * normal() };
    });
  });
  return { traces, speed, middle };
}
