import { trial, rate } from "./model.mjs";
import { removeOscillator, meanDoppler, turn, power, dipOrder } from "./estimate.mjs";

// Count correct directions in 40 seeded walks, 20 each way. A dip order may also give no answer.
export function score(setup, seed = 1000) {
  const result = { doppler: 0, turns: 0, dips: 0, wrongDips: 0 };
  for (let i = 0; i < 40; ++i) {
    const direction = i % 2 ? -1 : 1;
    const { traces } = trial(seed + i, { direction, ...setup });
    const [door, second] = traces.map(t => removeOscillator(t, rate));
    // For a positive angle, walking in moves away from the tower. That sign must be known.
    result.doppler += Number(meanDoppler(door, rate) * direction < 0);
    result.turns += Number((turn(second, rate) - turn(door, rate)) * direction > 0);
    // The existing trace has about 20 powers a second.
    const powers = traces.map(t => power(t).filter((_, j) => j % 10 === 0));
    const order = dipOrder(powers, rate / 10);
    result.dips += Number(order === direction);
    result.wrongDips += Number(order === -direction);
  }
  return result;
}
