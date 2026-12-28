import { score } from "./phase/score.mjs";

const degrees = d => d * Math.PI / 180;
const setups = [
  ["Crossing, ray in the door plane", { angle: 0 }],
  ["Crossing, ray at 15°", { angle: degrees(15) }],
  ["Crossing, ray at 45°", { angle: degrees(45) }],
  ["Crossing, 30° and an equal ray at -30°", { angle: degrees(30), echo: 1 }],
  ["Crossing, 15°, 15 dB SNR", { angle: degrees(15), snr: 15 }],
  ["Crossing, 15°, 5 dB SNR", { angle: degrees(15), snr: 5 }],
  ["Pass 1 m behind the receivers, 15°", { angle: degrees(15), offset: -1 }],
  ["Pass 3 m away on the tower side, 15°", { angle: degrees(15), offset: 3 }],
];

console.log("| Synthetic walk | Mean Doppler, one receiver | Doppler turn order, two receivers | Dip order, two receivers |");
console.log("| --- | ---: | ---: | ---: |");
for (const [name, setup] of setups) {
  const { doppler, turns, dips, wrongDips } = score(setup);
  console.log(`| ${name} | ${doppler}/40 | ${turns}/40 | ${dips}/40, ${wrongDips} wrong |`);
}
