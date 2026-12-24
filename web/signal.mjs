// Both detectors use the same calibration, threshold and timing on complete pairs.
export const threshold = 2.5;
export const maxGapMs = 200;
export const header = "ms,door_db,reference_db";

export function parseRow(line, last = -1) {
  const fields = line.split(",");
  if (fields.length !== 3 || !/^\d+$/.test(fields[0]) ||
      !fields.slice(1).every(s => /^-?\d+(\.\d+)?$/.test(s))) {
    throw Error("Expected ms,door_db,reference_db");
  }
  const [ms, door, reference] = fields.map(Number);
  if (!Number.isSafeInteger(ms) || ms <= last) throw Error("Time must increase in whole milliseconds");
  if ([door, reference].some(x => x < -120 || x > 10)) throw Error("Relative power outside -120 to 10 dB");
  return { ms, door, reference };
}

export function readTrace(text) {
  const lines = text.trimEnd().split(/\r?\n/);
  if (lines.shift() !== header || lines.length < 2) throw Error("Expected a paired CSV with a header and at least two rows");
  let last = -1;
  return lines.map(line => {
    const row = parseRow(line, last);
    last = row.ms;
    return row;
  });
}

class Detector {
  baseline = 0;
  count = 0;
  armed = true;
  since = null;

  sample(ms, power, dt) {
    if (this.count < 20) {
      this.baseline += (power - this.baseline) / ++this.count;
      return { fade: null, hit: false };
    }
    const fade = this.baseline - power;
    if (Math.abs(fade) < threshold / 2) {
      this.baseline -= fade * (1 - Math.exp(-dt / 8000));
    }
    const candidate = this.armed ? fade >= threshold : fade < threshold / 2;
    if (!candidate) this.since = null;
    else if (this.since === null) this.since = ms;
    else if (ms - this.since >= (this.armed ? 80 : 300)) {
      this.since = null;
      this.armed = !this.armed;
      return { fade, hit: !this.armed };
    }
    return { fade, hit: false };
  }
}

export function reader() {
  let last = -Infinity, paired, single;
  return ({ ms, door, reference }) => {
    const dt = ms - last;
    if (dt > maxGapMs) {
      paired = new Detector();
      single = new Detector();
    }
    last = ms;
    return {
      ms, door, reference,
      paired: paired.sample(ms, door - reference, dt),
      single: single.sample(ms, door, dt),
    };
  };
}

export function trigger(frame) {
  return { event: "crossing", ms: frame.ms, fade_db: Number(frame.paired.fade.toFixed(2)) };
}

// Trial windows are independent of detector state. Count every extra hit as false.
export function evaluate(frames, trials) {
  const start = frames[0].ms, end = frames.at(-1).ms;
  let gap = 0;
  for (let i = 1; i < frames.length; ++i) gap = Math.max(gap, frames[i].ms - frames[i - 1].ms);
  const rate = (frames.length - 1) * 1000 / (end - start);
  const result = { pairs: frames.length, rate, maxGapMs: gap };
  if (trials === undefined) return result;
  if (!Array.isArray(trials) || trials.length !== 40 ||
      trials.filter(t => t?.kind === "cross").length !== 20) throw Error("Need 20 crossings and 20 passes");
  let previous = start;
  for (const t of trials) {
    if (!["pass", "cross"].includes(t?.kind) || !Number.isSafeInteger(t.start) ||
        !Number.isSafeInteger(t.end) || t.start < previous || t.start >= t.end || t.end > end) {
      throw Error("Invalid, overlapping or uncovered trial windows");
    }
    previous = t.end;
  }
  result.covered = trials.every(t => frames.some(f => f.ms >= t.start && f.ms < t.end && f.paired.fade !== null));
  for (const mode of ["paired", "single"]) {
    const hits = frames.filter(f => f[mode].hit);
    let crossings = 0, passTriggers = 0;
    for (const { kind, start, end } of trials) {
      const n = hits.filter(f => f.ms >= start && f.ms < end).length;
      if (kind === "cross") crossings += Number(n > 0);
      else passTriggers += n;
    }
    const misses = 20 - crossings;
    const falseTriggers = hits.length - crossings;
    result[mode] = {
      crossings, passTriggers, extraTriggers: falseTriggers - passTriggers,
      errors: misses + falseTriggers,
    };
  }
  result.improved = result.paired.errors < result.single.errors;
  result.pass = result.covered && rate >= 10 && gap <= maxGapMs && result.paired.crossings >= 18 &&
    result.paired.passTriggers <= 1 && !result.paired.extraTriggers && result.improved;
  return result;
}
