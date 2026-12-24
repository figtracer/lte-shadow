import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { simulate } from "../web/demo.mjs";
import { readTrace, reader, evaluate, header } from "../web/signal.mjs";

function samples(n, dt = 50) {
  return Array.from({ length: n }, (_, i) => ({ ms: i * dt, door: -40, reference: -50 }));
}

function csv(rows) {
  return [header, ...rows.map(r => [r.ms, r.door, r.reference].join(","))].join("\r\n");
}

test("reject missing powers, extra fields, invalid times and non-finite data", () => {
  for (const bad of ["50,,-42", "50,-45,-42,0", "0,-43,-42", "-1,-43,-42", "50,NaN,-42", "50,0,999"]) {
    assert.throws(() => readTrace(header + "\n0,-44,-50\n" + bad));
  }
  assert.throws(() => readTrace("ms,door,other\n0,0,0\n1,0,0"));
});

test("cancel a shared fade and fire only once per sustained local fade", () => {
  const rows = samples(100);
  for (let i = 20; i < 32; ++i) {
    rows[i].door -= 6;
    rows[i].reference -= 6;
  }
  rows[41].door -= 9;
  for (let i = 50; i < 100; ++i) if (i < 70 || i >= 80) rows[i].door -= 5;
  const frames = readTrace(csv(rows)).map(reader());
  assert.deepEqual(frames.filter(f => f.single.hit).map(f => f.ms), [1100, 2600, 4100]);
  assert.deepEqual(frames.filter(f => f.paired.hit).map(f => f.ms), [2600, 4100]);
});

test("a gap cancels pending hits and requires fresh calibration", () => {
  const rows = samples(60, 100);
  for (const r of rows.slice(20)) r.door -= 4;
  for (const r of rows.slice(21)) r.ms += 101;
  const frames = rows.map(reader());
  assert.equal(frames[40].paired.fade, null);
  assert.equal(frames[41].paired.fade, 0);
  assert.ok(frames.every(f => !f.paired.hit));
});

test("score all 40 labelled windows, including delayed or duplicate triggers", () => {
  const { rows, trials } = simulate();
  const frames = rows.map(reader());
  const report = evaluate(frames, trials);
  assert.equal(report.pass, true);
  assert.equal(report.rate, 20);
  assert.equal(report.paired.crossings, 20);
  assert.equal(report.paired.passTriggers, 0);
  assert.equal(report.single.passTriggers, 8);
  frames.find(f => f.ms === trials[0].start).paired.hit = true;
  const duplicate = evaluate(frames, trials);
  assert.equal(duplicate.paired.extraTriggers, 1);
  assert.equal(duplicate.pass, false);
  assert.throws(() => evaluate(frames, trials.slice(1)));
  assert.throws(() => evaluate(frames, trials.toReversed()));
});

test("reject poor cadence, uncovered trials and a tie with one receiver", () => {
  const { rows, trials } = simulate();
  const frames = rows.map(reader());
  assert.equal(evaluate(frames.filter((_, i) => i % 3 === 0 || i === frames.length - 1), trials).pass, false);
  assert.equal(evaluate(frames.filter(f => f.ms < 5000 || f.ms > 5300), trials).pass, false);
  assert.throws(() => evaluate(frames.slice(0, -1), trials));
  for (const f of frames) f.single = f.paired;
  assert.equal(evaluate(frames, trials).pass, false);
});

test("CLI streams only silent paired events and separates file reports", t => {
  const dir = mkdtempSync(join(tmpdir(), "shadow-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "test.csv"), labels = join(dir, "trials.json");
  const { rows, trials } = simulate(3);
  const input = csv(rows);
  writeFileSync(file, input);
  writeFileSync(labels, JSON.stringify(trials));
  const run = (...args) => spawnSync(process.execPath, ["shadow.mjs", ...args], { input, encoding: "utf8" });
  const result = run(file, labels);
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stderr).paired.crossings, 19);
  const stream = run("-");
  assert.equal(stream.status, 0);
  assert.equal(stream.stderr, "");
  assert.equal(stream.stdout, result.stdout);
  const events = stream.stdout.trim().split("\n").map(line => JSON.parse(line));
  assert.equal(events.length, 19);
  assert.deepEqual(Object.keys(events[0]), ["event", "ms", "fade_db"]);
  assert.equal(events[0].event, "crossing");
  writeFileSync(file, csv(rows.map(r => ({ ...r, reference: -50 }))));
  assert.equal(run(file, labels).status, 1);
  writeFileSync(file, input + "\nmalformed");
  assert.equal(run(file).status, 2);
  assert.equal(run(file).stdout, "");
});
