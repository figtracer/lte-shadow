"""Poll two USB serial receivers on one monotonic clock. POSIX, Python 3."""
import argparse
import getpass
import json
import os
import re
import select
import sys
import termios
import time
import tty
import warnings
from contextlib import ExitStack
from itertools import count

# A pair must fit inside half a poll interval, including both USB trips.
PERIOD = 0.080
MAX_SPAN = PERIOD / 2


def exchange(ports, command, pattern, timeout):
    start = time.monotonic()
    for port in ports:
        if port.write(command) != len(command):
            raise OSError("Incomplete serial command")
    pending = {port: b"" for port in ports}
    replies = {}
    while pending:
        left = start + timeout - time.monotonic()
        if left <= 0:
            raise TimeoutError("No receiver reply. Check firmware and reset both boards.")
        for port in select.select(list(pending), [], [], left)[0]:
            data = port.read(256)
            if not data:
                raise OSError("Receiver disconnected")
            lines = (pending[port] + data).split(b"\n")
            pending[port] = lines.pop()[-128:]
            for line in lines:
                line = line.rstrip(b"\r")
                if line == b"ERR":
                    raise ValueError("Receiver setup failed")
                if re.fullmatch(pattern, line):
                    replies[port] = line
                    del pending[port]
                    break
    return [replies[p] for p in ports]


def trial_plan(first_ms):
    # Allow five seconds for calibration, three for the action and three to reset.
    plan = []
    for i in range(40):
        ms = first_ms + 5000 + i * 6000
        plan.append({"start": ms, "end": ms + 3000, "kind": "cross" if i % 2 == 0 else "pass"})
    return plan


def capture(ports, settings, labels):
    exchange(ports, b"?\n", b"SHADOW/1", 3)
    exchange(ports, b"T " + settings + b"\n", b"OK", 2)
    print("ms,door_db,reference_db", flush=True)
    origin = last = time.monotonic()
    trials = None
    cue = 0
    for seq in count(1):
        start = time.monotonic()
        tag = str(seq).encode()
        replies = exchange(ports, b"S " + tag + b"\n",
                           rb"(M " + tag + rb"|P " + tag + rb" -?\d+\.\d{2})", 2)
        end = time.monotonic()
        if end - start <= MAX_SPAN and all(r.startswith(b"P ") for r in replies):
            ms = round(((start + end) / 2 - origin) * 1000)
            print(ms, *(r.split()[2].decode() for r in replies), sep=",", flush=True)
            last = end
            if labels and not trials:
                trials = trial_plan(ms)
                json.dump(trials, labels, indent=2)
                labels.flush()
                print("Keep the doorway clear for 5 seconds.", file=sys.stderr)
        elif end - last > 3:
            print("No timely pair for 3 s. Check lock and USB.", file=sys.stderr)
            last = end
        if trials:
            elapsed = (end - origin) * 1000
            if cue < len(trials) and elapsed >= trials[cue]["start"]:
                print(f'{cue + 1}/40  {trials[cue]["kind"].upper()} now', file=sys.stderr)
                cue += 1
            if elapsed >= trials[-1]["end"] + 1000:
                return
        time.sleep(max(0, start + PERIOD - time.monotonic()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("door")
    parser.add_argument("reference")
    parser.add_argument("--trials", metavar="FILE", help="cue 40 actions and save planned windows")
    args = parser.parse_args()
    if os.path.samefile(args.door, args.reference):
        parser.error("Choose distinct devices")
    with ExitStack() as stack:
        ports = []
        for path in (args.door, args.reference):
            port = stack.enter_context(open(path, "r+b", buffering=0))
            stack.callback(termios.tcsetattr, port, termios.TCSANOW, termios.tcgetattr(port))
            tty.setraw(port)
            attrs = termios.tcgetattr(port)
            attrs[4] = attrs[5] = termios.B115200
            termios.tcsetattr(port, termios.TCSAFLUSH, attrs)
            ports.append(port)
        warnings.simplefilter("error", getpass.GetPassWarning)
        settings = getpass.getpass("Shared downlink kHz and PCI (hidden, space-separated): ")
        if not re.fullmatch(r"[0-9]{7} [0-9]{1,3}", settings):
            sys.exit("Expected seven digits, a space and one to three digits")
        labels = stack.enter_context(open(args.trials, "x")) if args.trials else None
        capture(ports, settings.encode(), labels)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except getpass.GetPassWarning:
        sys.exit("Run from an interactive terminal with hidden input")
    except (OSError, ValueError) as error:
        sys.exit(str(error))
