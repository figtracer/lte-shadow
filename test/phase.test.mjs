import { test } from "node:test";
import assert from "node:assert/strict";
import { channel, trial, receivers, rate, wavelength } from "../phase/model.mjs";
import { removeOscillator, meanDoppler, power, dipOrder } from "../phase/estimate.mjs";
import { score } from "../phase/score.mjs";

const angle = Math.PI / 12;

// Noise-free door samples of a 1.2 m/s walk, centered in time.
function walk(direction, y, angle, block) {
  return Array.from({ length: 1201 }, (_, i) =>
    channel({ x: direction * 1.2 * (i - 600) / rate, y }, receivers[0], [{ angle, gain: 1, phase: 0 }], block));
}

test("one receiver sees identical samples for in and out when the ray is in the door plane", () => {
  assert.deepEqual(walk(1, 1, 0, 0.4), walk(-1, 1, 0, 0.4));
  assert.notDeepEqual(walk(1, 1, angle, 0.4), walk(-1, 1, angle, 0.4));
});

test("a mirrored pass differs from a crossing only by a constant phase and the shadow", () => {
  const cross = walk(1, 1, 0, 0), pass = walk(1, -1, 0, 0);
  const turned = 4 * Math.PI / wavelength;
  for (const [i, { re, im }] of pass.entries()) {
    const a = cross[i].re - 1, b = cross[i].im;
    assert.ok(Math.abs(re - 1 - (a * Math.cos(turned) + b * Math.sin(turned))) < 1e-9);
    assert.ok(Math.abs(im - (b * Math.cos(turned) - a * Math.sin(turned))) < 1e-9);
  }
});

test("Doppler goes from positive to negative for both directions and for passes", () => {
  for (const direction of [1, -1]) {
    for (const y of [1, -1, 3]) {
      const samples = walk(direction, y, angle, 0);
      const before = meanDoppler(samples.slice(0, 600), rate), after = meanDoppler(samples.slice(600), rate);
      assert.ok(before > 0 && after < 0);
      assert.ok(Math.max(before, -after) < 2 * 1.2 / wavelength);
    }
  }
});

test("mean Doppler gives direction only when one side of the doorway faces the tower", () => {
  assert.ok(score({ angle }).doppler >= 38);
  for (const setup of [{ angle: 0 }, { angle: Math.PI / 6, echo: 1 }]) {
    const { doppler } = score(setup);
    assert.ok(doppler >= 12 && doppler <= 28);
  }
});

test("two receivers give direction by order, but only the dips reject a pass behind them", () => {
  const cross = score({ angle: 0 }), pass = score({ angle: 0, offset: -1 });
  assert.ok(cross.turns >= 38);
  assert.ok(cross.dips >= 24 && cross.wrongDips === 0);
  assert.ok(pass.turns >= 38);
  assert.equal(pass.dips + pass.wrongDips, 0);
});

test("a steep ray breaks the turn order and weak samples break both Doppler readings", () => {
  assert.ok(score({ angle: Math.PI / 4 }).turns < 34);
  const weak = score({ angle, snr: 5 });
  assert.ok(weak.turns < 34 && weak.doppler < 34);
});

test("each receiver's oscillator offset drops out, and a shared fade has no order", () => {
  const { traces } = trial(1, { direction: 1, angle });
  const shifted = traces[0].map(({ re, im }, i) => {
    const phase = 2 * Math.PI * 1234.5 * i / rate;
    return { re: re * Math.cos(phase) - im * Math.sin(phase), im: re * Math.sin(phase) + im * Math.cos(phase) };
  });
  const [a, b] = [traces[0], shifted].map(t => meanDoppler(removeOscillator(t, rate), rate));
  assert.ok(Math.abs(a - b) < 1e-6);
  assert.equal(dipOrder([power(traces[0]), power(traces[0])], rate), 0);
});
