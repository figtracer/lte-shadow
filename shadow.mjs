import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { reader, parseRow, readTrace, header, evaluate, trigger } from "./web/signal.mjs";
import { simulate } from "./web/demo.mjs";

function emit(frame) {
  if (frame.paired.hit) console.log(JSON.stringify(trigger(frame)));
}

async function run() {
  const [file, labels, ...rest] = process.argv.slice(2);
  if (!file || rest.length || (labels && ["-", "--demo"].includes(file))) {
    throw Error("Usage: node shadow.mjs --demo | - | trace.csv [trials.json]");
  }
  const processPair = reader();
  if (file === "-") {
    let last = -1, first = true;
    for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
      if (first) {
        if (line !== header) throw Error("Missing paired CSV header");
        first = false;
        continue;
      }
      const row = parseRow(line, last);
      last = row.ms;
      emit(processPair(row));
    }
    if (last < 0) throw Error("Empty trace");
    return;
  }
  const demo = file === "--demo";
  const { rows, trials } = demo ? simulate() : {
    rows: readTrace(readFileSync(file, "utf8")),
    trials: labels ? JSON.parse(readFileSync(labels, "utf8")) : undefined,
  };
  const frames = rows.map(processPair);
  const report = evaluate(frames, trials);
  frames.forEach(emit);
  console.error(JSON.stringify({ source: demo ? "synthetic" : "file", ...report }, null, 2));
  if (report.pass === false) process.exitCode = 1;
}

run().catch(error => {
  console.error(error.message);
  process.exitCode = 2;
});
