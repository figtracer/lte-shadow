# Two receivers, one clock

Use two ESP32-S3 boards with USB serial and antennas suitable for the chosen downlink. Mount both firmly. Put one at the doorway and one where the person will not walk near it. Keep the antenna positions, orientation and gain fixed for the full run. Use a controlled site with consenting participants.

You need a known FDD downlink with normal cyclic prefix and a shared local physical cell selector. The adapter does not discover networks. Both boards must hear the same source. A frequency and selector can be reused by different transmitters, so they cannot prove that condition. Avoid locations with ambiguous coverage.

## Build in a disposable checkout

Use the ESP-IDF 6.1.1 environment specified by [NoModem](https://github.com/jonathanmuller/NoModem/tree/894ad5ba5fbcc533729b2a003d1a88e1adf56fc5). Run these commands from LTE Shadow. The adapter uses the pinned scanner in place. It does not vendor NoModem or require its modem application.

```sh
git clone https://github.com/jonathanmuller/NoModem.git ../NoModem-shadow
git -C ../NoModem-shadow checkout --detach 894ad5ba5fbcc533729b2a003d1a88e1adf56fc5
python3 hardware/prepare.py ../NoModem-shadow
sh test/tracking.sh ../NoModem-shadow
```

Preparation requires a clean checkout. It changes the scanner's CMake source list and adds the adapter entry point. The host test needs a C compiler and a POSIX shell. It feeds a synthetic burst through the tracking path, real PSS search, SSS check and power calculation. It substitutes the hardware clock, capture and OS interfaces. It does not compile an ESP32-S3 image.

Set `DOOR_PORT` and `REFERENCE_PORT` to the two serial device paths. Flashing replaces the installed firmware. Check the paths first.

```sh
(
  cd ../NoModem-shadow/apps/cell_scan
  idf.py set-target esp32s3 &&
  idf.py build &&
  idf.py -p "$DOOR_PORT" flash &&
  idf.py -p "$REFERENCE_PORT" flash
)
```

Use native USB Serial/JTAG. For boards with only a USB-to-UART bridge, replace the target command with `idf.py -D CONSOLE_UART=1 set-target esp32s3`. Keep the upstream [post-link receive-only check](https://github.com/jonathanmuller/NoModem/blob/894ad5ba5fbcc533729b2a003d1a88e1adf56fc5/apps/cell_scan/no_tx.cmake) enabled. Do not flash if it fails. Only build the adapted cell scanner. No SIM, attachment, Wi-Fi connection or RF transmitter is needed.

## Capture

Close other serial monitors. On macOS or Linux, start the live event stream from an interactive terminal.

```sh
python3 hardware/capture.py "$DOOR_PORT" "$REFERENCE_PORT" | tee trace.csv | node shadow.mjs -
```

The hidden prompt takes the downlink in kHz and the physical cell index, separated by a space. The frequency must be on the supported 100 kHz raster. The host verifies both firmware banners and sends identical settings over the USB cables. Settings stay in memory. Power down both receivers after use. The adapter records only relative time and two powers. Keep raw logs and captures private.

Keep the doorway clear during calibration. Stop with Ctrl-C. If no pairs arrive, check the tuning, antenna placement and board clocks. The adapter uses a wide offset search without stored crystal calibration. If lock is intermittent, measure the gaps before relying on triggers.

## Run 40 trials

Choose unused filenames. The label writer refuses to replace an existing file. Shell redirection replaces an existing CSV.

```sh
python3 hardware/capture.py "$DOOR_PORT" "$REFERENCE_PORT" --trials trials.json > run.csv
node shadow.mjs run.csv trials.json > events.jsonl
```

Start clear. After five seconds the terminal alternates CROSS and PASS every six seconds. Finish each action in the first three seconds and stay clear for the next three. Cross the threshold once on CROSS. Walk nearby on PASS without crossing. Have an observer verify the actions. The saved windows describe cues only. If timing slips, use independent annotations or repeat the run. Keep the detector settings fixed across both conditions. Inspect the trace and report dropouts with the results.

## Sampling path and limits

[NoModem scan.c lines 105–124](https://github.com/jonathanmuller/NoModem/blob/894ad5ba5fbcc533729b2a003d1a88e1adf56fc5/apps/cell_scan/main/scan.c#L105-L124) estimate relative PSS power from correlation and symbol energy. The [stock lock loop at lines 361–394](https://github.com/jonathanmuller/NoModem/blob/894ad5ba5fbcc533729b2a003d1a88e1adf56fc5/apps/cell_scan/main/scan.c#L361-L394) budgets one second per report. That cadence misses short fades.

The replacement entry point uses fixed gain and the same search internals. Acquisition uses a full round and the upstream image check. That check can accept a candidate if a 40 MS/s capture fails. Tracking predicts the next 5 ms PSS phase and centers it in one burst. Each poll requires a strong SSS match to the selected cell. A miss clears phase. Acquisition and missing results never enter the trace. The adapter does not run the scanner shell, read MIB or SIB1, or export raw samples or network identifiers.

The host targets one poll every 80 ms (12.5 pairs/s before losses). Each request carries a sequence number. Both replies must match and arrive within a single 40 ms interval, half the polling period. The host records the interval midpoint on its monotonic clock. This bounds the pair's capture span but does not synchronize the two oscillators. USB stalls, reacquisition and processing cost can reduce throughput below 10 pairs/s. No on-board timing has been measured.

The adapter C file uses AGPL-3.0-or-later, consistent with the [upstream scanner license](https://github.com/jonathanmuller/NoModem/blob/894ad5ba5fbcc533729b2a003d1a88e1adf56fc5/LICENSE). The upstream checkout and any built firmware stay outside this repository.
