// A repeatable stress case for common fades. The detector never sees these labels.
export function simulate(seed = 42) {
  function noise() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  }
  const rows = [], trials = [];
  for (let i = 0; i < 40; ++i) {
    const start = 2500 + i * 3000;
    const kind = i % 2 ? "pass" : "cross";
    trials.push({ kind, start, end: start + 2200 });
    const depth = kind === "cross" ? 4.8 + noise() * 4 : 1 + noise();
    const common = noise() > 0.15 ? 4 + noise() * 2 : 0;
    const width = 270 + noise() * 180;
    for (let ms = i ? start - 800 : 0; ms < start + 2200; ms += 50) {
      const x = ms - start - 900;
      const shadow = depth * Math.exp(-0.5 * (x / width) ** 2);
      const drift = Math.sin(ms / 5700) * 0.42 - common * Math.exp(-0.5 * ((x - 90) / 320) ** 2);
      const door = -47 + drift - shadow + noise() * 0.8;
      const reference = -53 + drift * 0.94 + noise() * 0.6;
      rows.push({ ms, door, reference });
    }
  }
  rows.push({ ms: trials.at(-1).end, door: -47, reference: -53 });
  return { rows, trials };
}
