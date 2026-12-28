# LTE Shadow

Can a person crossing a doorway cause a detectable dip in an LTE downlink? LTE Shadow compares two fixed ESP32-S3 receivers on the same cell. One sits beside the doorway. The other sits outside the walking path and measures changes common to both receivers.

The instrument runs locally. It emits silent events that a user-supplied instrument can consume. It has no audio engine, radio transmit path or network connection requirement at runtime.

**Status** · The replay, serial adapter and host-side signal tests work with synthetic input. No physical doorway measurements or ESP32-S3 build results are available yet.

![LTE Shadow replay showing a common fade rejected by the paired detector](web/replay.png)

## Try the instrument

Use a modern browser, Python 3 and Node.js 22 or later. No package install is needed.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory web
```

Open [localhost:8000](http://127.0.0.1:8000). Press play, jump between trials or drag the timeline. The demo opens paused at a crossing. Look at the orange peak just before it. The door receiver alone fired on a nearby pass. The reference also dipped, so the paired trace stayed below threshold.

Each contour shows a recent pair. The newest sample is in front. Height responds to fade. Ripples are decorative. Read the chart for dB values. **Open CSV** replays a local trace and reports counts without assuming ground truth.

## Run the reader

```sh
node shadow.mjs --demo
node shadow.mjs trace.csv
node shadow.mjs trace.csv trials.json
```

A CSV contains one complete pair per line. Time increases strictly in whole milliseconds on a common clock. Powers are relative dB. Omit missing pairs and leave the elapsed time intact.

```csv
ms,door_db,reference_db
0,-47.81,-53.02
80,-47.63,-53.19
160,-48.12,-53.08
```

The CLI writes one JSON event per paired trigger to stdout. File and demo runs process as fast as possible and write a summary to stderr. Use `node shadow.mjs -` for line-by-line input at the source's pace. It keeps only detector state.

```json
{"event":"crossing","ms":3250,"fade_db":3.29}
```

For timed replay, connect your own instrument to the browser event. Playback emits events as it passes each trigger. Seeking is silent.

```js
window.addEventListener("lte-shadow", ({ detail }) => {
  console.log(detail.ms, detail.fade_db);
});
```

## What the comparison measures

The paired input is door power minus reference power. The single input is door power alone. Both detectors see exactly the same times. Each averages the first 20 samples with the doorway clear. A positive fade is the baseline minus the current input.

A fade of at least 2.5 dB for 80 ms fires once. Recovery below 1.25 dB for 300 ms rearms the detector. This rejects isolated dips and avoids repeated hits during one crossing. The baseline follows small changes within 1.25 dB with an eight-second time constant. A gap over 200 ms restarts calibration. These are experimental settings. A persistent change in placement requires a restart.

The demo adds shared drift, occasional common dips, independent noise and stronger local dips on crossings. This deliberately favors subtraction when both receivers see a common dip. The default simulation missed three shallow crossings at 3 dB, so the demo uses 2.5 dB. The same threshold applies to both detectors.

| Synthetic input | Pairs/s | Paired crossings | Paired false triggers in 20 passes | Door-only crossings | Door-only false triggers in 20 passes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Default, seed 42 | 20 | 20/20 | 0 | 20/20 | 8 |
| Separate seed 3 | 20 | 19/20 | 0 | 20/20 | 5 |

The rate comes from trace timestamps. These results test the software against its input model. They cannot establish radio throughput, accuracy in a room or the benefit of a reference in that room. Moving the reference, unrelated multipath or loss of lock during a fade can all hurt detection.

[LTE Shadow with phase](PHASE.md) models what complex sync samples could add, such as the direction of a crossing. It is a model only.

## Measure a doorway

Follow the [receiver and capture guide](hardware/README.md) to collect a trace. The guided run writes a separate JSON array of 20 crossings and 20 nearby passes. You can also supply independent annotations. Use ordered, non-overlapping windows in trace milliseconds, inclusive at the start and exclusive at the end. Each entry has this shape.

```json
{"kind":"cross","start":5000,"end":8000}
```

Use `"pass"` when the person walks nearby without crossing. Labels only enter scoring. The detector runs continuously through the entire trace.

The scorer requires an average of at least 10 valid pairs/s, at least 18 of 20 crossings, at most one trigger in 20 passes and fewer errors than door only. Rate is the number of intervals divided by elapsed time from first to last pair. Errors include misses and every trigger beyond one per crossing. The scorer also rejects gaps over 200 ms, windows with no calibrated sample, duplicate paired triggers and paired triggers outside the windows. Inspect the counts even when a run fails. A scored run exits with 0 for success, 1 for a missed target or 2 for invalid input.

## Checks

```sh
node --test
python3 -m unittest discover -s test -v
```

The Python checks use POSIX pseudo-terminals. The [hardware guide](hardware/README.md) includes a host test against the pinned NoModem search code and a separate target build.
