import { simulate } from "./demo.mjs";
import { readTrace, reader, evaluate, maxGapMs, threshold, trigger } from "./signal.mjs";

const el = id => document.getElementById(id);
let frames, trials, start, end, position, index, playing = false, previousTime, animation;
el("threshold").textContent = threshold + " dB threshold";

function load(rows, labels) {
  pause();
  frames = rows.map(reader());
  trials = labels;
  start = rows[0].ms;
  end = rows.at(-1).ms;
  const report = evaluate(frames, labels);
  const demo = Boolean(labels);
  el("source").textContent = demo ? "Synthetic replay" : "CSV replay";
  el("rate").textContent = report.rate.toFixed(1) + " pairs/s";
  el("demo").hidden = demo;
  el("previous").hidden = el("next").hidden = !demo;
  el("title").textContent = demo ? "Trial results" : "Trigger counts";
  el("a").textContent = demo ? "Crossings" : "Triggers";
  el("b").textContent = demo ? "False triggers" : "Max fade";
  el("results").replaceChildren();
  for (const mode of ["paired", "single"]) {
    const row = el("results").insertRow();
    row.insertCell().textContent = mode === "paired" ? "Paired" : "Door only";
    if (demo) {
      row.insertCell().textContent = report[mode].crossings + " / 20";
      row.insertCell().textContent = report[mode].passTriggers + " / 20 passes";
    } else {
      row.insertCell().textContent = frames.filter(f => f[mode].hit).length;
      const peak = frames.reduce((p, f) => Math.max(p, f[mode].fade ?? -Infinity), -Infinity);
      row.insertCell().textContent = Number.isFinite(peak) ? peak.toFixed(1) + " dB" : "—";
    }
  }
  el("note").textContent = demo
    ? "Synthetic data only. Both detectors use the same threshold and timing."
    : "Unlabelled trace. Largest gap " + report.maxGapMs + " ms. Use trial labels in the CLI to score accuracy.";
  el("seek").max = end - start;
  el("length").textContent = clock(end - start);
  seek(demo ? frames.find(f => f.paired.hit && f.ms >= 8000)?.ms ?? start : start);
}

function showDemo() {
  const { rows, trials } = simulate();
  load(rows, trials);
}

function clock(ms) {
  return [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60].map(n => String(n).padStart(2, "0")).join(":");
}

function pause() {
  cancelAnimationFrame(animation);
  playing = false;
  el("play").setAttribute("aria-label", "Play");
  el("icon").setAttribute("d", "M6 3v18l15-9z");
}

function seek(ms) {
  position = Math.min(end, Math.max(start, ms));
  index = frames.findLastIndex(f => f.ms <= position);
  render();
}

function tick(now) {
  if (!playing) return;
  position = Math.min(end, position + (now - previousTime) * Number(el("speed").value));
  previousTime = now;
  while (frames[index + 1]?.ms <= position) {
    const f = frames[++index];
    if (f.paired.hit) window.dispatchEvent(new CustomEvent("lte-shadow", { detail: trigger(f) }));
  }
  render();
  if (position === end) pause();
  else animation = requestAnimationFrame(tick);
}

el("play").onclick = () => {
  if (playing) return pause();
  if (position === end) seek(start);
  playing = true;
  previousTime = performance.now();
  el("play").setAttribute("aria-label", "Pause");
  el("icon").setAttribute("d", "M6 4h3v16H6zM15 4h3v16h-3z");
  animation = requestAnimationFrame(tick);
};
el("previous").onclick = () => seek(trials.findLast(t => t.start < position - 250)?.start ?? start);
el("next").onclick = () => seek(trials.find(t => t.start > position)?.start ?? end);
el("seek").oninput = e => seek(start + Number(e.target.value));
el("demo").onclick = showDemo;
el("open").onclick = () => el("file").click();
el("file").onchange = async e => {
  try {
    load(readTrace(await e.target.files[0].text()));
    el("error").hidden = true;
  } catch (error) {
    el("error").textContent = error.message;
    el("error").hidden = false;
  }
  e.target.value = "";
};
window.addEventListener("resize", render);
document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });

function render() {
  const frame = frames[index];
  const gap = position - frame.ms > maxGapMs;
  const fade = gap ? null : frame.paired.fade;
  let first = index;
  while (first > 0 && frames[first - 1].ms >= position - 8000) --first;
  const recent = frames.slice(first, index + 1);
  const pulse = !gap && recent.some(f => f.paired.hit && position - f.ms < 450);
  el("gate").classList.toggle("active", pulse);
  el("status").textContent = pulse ? "Trigger" : fade === null ? "Waiting" : "Listening";
  el("fade").textContent = fade === null ? "—" : fade.toFixed(1);
  el("state").textContent = gap ? "Signal gap" : fade === null ? "Calibrating" : "Paired fade";
  const trial = trials?.find(t => position >= t.start && position < t.end);
  el("trial").textContent = trial ? "Trial " + String(trials.indexOf(trial) + 1).padStart(2, "0") +
    " / " + trials.length + "  ·  " + (trial.kind === "cross" ? "Crossing" : "Pass") : "";
  el("time").textContent = clock(position - start);
  el("seek").value = position - start;
  el("seek").style.setProperty("--pos", 100 * (position - start) / (end - start) + "%");
  surface(recent, pulse);
  chart(recent);
}

function canvas(id) {
  const node = el(id);
  const w = node.clientWidth, h = node.clientHeight;
  const scale = Math.min(2, devicePixelRatio);
  if (node.width !== Math.round(w * scale) || node.height !== Math.round(h * scale)) {
    node.width = Math.round(w * scale);
    node.height = Math.round(h * scale);
  }
  const ctx = node.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

// One contour per sample. Height encodes paired fade. Width and ripples are decorative.
function surface(recent, pulse) {
  const { ctx, w, h } = canvas("field");
  const compact = w < 640;
  const cx = w * (compact ? .58 : .56);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#b1a5ff0d";
  for (let x = cx % 44; x < w; x += 44) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  const color = ctx.createLinearGradient(0, 0, w, 0);
  for (const [stop, hex] of [[0,"#7254ff00"],[.21,"#775fff"],[.43,"#ba9cff"],
    [.58,pulse ? "#bcffae" : "#f7e3ff"],[.76,"#898aff"],[1,"#685aff00"]]) color.addColorStop(stop, hex);
  for (const f of recent) {
    const t = 1 - (position - f.ms) / 4000;
    if (t <= 0 || f.paired.fade === null) continue;
    const phase = f.ms / 400;
    const base = h * (.52 + .345 * t);
    const amplitude = h * (.105 + .105 * Math.max(-.6, Math.min(5, f.paired.fade))) * (compact ? .65 : 1);
    ctx.beginPath();
    for (let i = 0; i <= 320; ++i) {
      const x = i / 320;
      const u = (x - cx / w) * (compact ? 5 : 6);
      const envelope = Math.exp(-u * u * .86);
      const ripple = .65 * Math.cos(7 * u - phase) + .4 * Math.sin(12 * u + phase * .8) +
        .24 * Math.sin(23 * u - phase) + .11 * Math.sin(41 * u + phase);
      const y = base - envelope * (amplitude * (1 + ripple * .2) + h * ripple * .052) +
        3 * Math.sin(31 * x + phase);
      ctx.lineTo(x * w, y);
    }
    ctx.globalAlpha = .12 + .88 * t;
    ctx.strokeStyle = color;
    ctx.lineWidth = t > .985 ? 2 : 1;
    ctx.stroke();
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.fillStyle = "#15132866";
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function chart(recent) {
  const { ctx, w, h } = canvas("chart");
  const x = ms => 28 + (w - 33) * (1 - (position - ms) / 8000);
  let low = -2, high = 8;
  for (const f of recent) {
    low = Math.min(low, f.paired.fade, f.single.fade);
    high = Math.max(high, f.paired.fade, f.single.fade);
  }
  const step = Math.ceil((high - low) / 5);
  low = Math.floor(low / step) * step;
  high = Math.ceil(high / step) * step;
  const y = db => 9 + (h - 18) * (high - db) / (high - low);
  ctx.font = "11px monospace";
  ctx.fillStyle = "#767386";
  const ticks = [];
  for (let db = high; db >= low; db -= step) ticks.push(db);
  for (const db of [...ticks, threshold]) {
    const line = db === threshold;
    ctx.strokeStyle = line ? "#827a96" : "#ecebf0";
    if (!line) ctx.fillText(db, 3, y(db) + 4);
    ctx.setLineDash(line ? [4, 4] : []);
    ctx.beginPath();
    ctx.moveTo(26, y(db));
    ctx.lineTo(w, y(db));
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const mode of ["single", "paired"]) {
    ctx.beginPath();
    ctx.lineWidth = 2;
    ctx.strokeStyle = mode === "paired" ? "#624adc" : "#e28347";
    let last = -Infinity;
    for (const f of recent) {
      if (f[mode].fade === null) continue;
      const point = [x(f.ms), y(f[mode].fade)];
      if (f.ms - last > maxGapMs) ctx.moveTo(...point);
      else ctx.lineTo(...point);
      last = f.ms;
    }
    ctx.stroke();
  }
}

showDemo();
