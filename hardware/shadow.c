// SPDX-License-Identifier: AGPL-3.0-or-later
// Build in place of the scanner console. Keep the pinned search internals private.
#include <stdio.h>
#include "scan.c"

static int target = -1;
static uint64_t phase;

// Center the next PSS in the capture. A full six-burst search is only for acquisition.
static int track(struct cell *hits)
{
    const uint64_t period = 5 * cyc_ms;
    const uint64_t earliest = sdr_cycles64() + 2 * cyc_ms;
    uint64_t at = phase - cyc_ms / 2;
    if (at < earliest) at += ((earliest - at + period - 1) / period) * period;

    const int64_t wait = ((int64_t)at - (int64_t)sdr_cycles64()) / SDR_CYCLES_PER_US;
    if (wait > 1000) sdr_sleep_us(wait - 1000);
    struct esp_sdr_rx_burst burst;
    uint64_t start;
    if (esp_sdr_rx_capture_at(ESP_SDR_RATE_16MSPS, burst_n, &burst, at, 3000, &start))
        return 0;
    return burst_cells(&burst, start, CS_SHIFTS_WIDE, hits, 0, 6);
}

static void sample(unsigned seq)
{
    struct cell hits[6];
    const int count = phase ? track(hits) : pss_round(CS_SHIFTS_WIDE, hits, 6);
    for (int i = 0; i < count; ++i) {
        const struct cell *hit = &hits[i];
        if (hit->pci != target || hit->weak || hit->layout != CS_FDD_NORMAL) continue;
        if (!phase && !real_cell(hit)) break;
        // Never pair a slow acquisition round with a current sample.
        if (phase) P("P %u %.2f\n", seq, hit->signal_db);
        else P("M %u\n", seq);
        phase = hit->t_pss;
        return;
    }
    phase = 0;
    P("M %u\n", seq);
}

static void command(const char *line)
{
    long khz;
    int pci;
    unsigned seq;
    char extra;
    if (!strcmp(line, "?")) {
        P("SHADOW/1\n");
    } else if (sscanf(line, "T %7ld %3d%c", &khz, &pci, &extra) == 2) {
        target = -1;
        phase = 0;
        if (khz >= 1840000 && khz <= 2780000 && khz % 100 == 0 &&
            scan_band(khz) && pci >= 0 && pci < 504 && tune_khz(khz) == 0) {
            target = pci;
            P("OK\n");
        } else {
            P("ERR\n");
        }
    } else if (target >= 0 && sscanf(line, "S %9u%c", &seq, &extra) == 1) {
        sample(seq);
    }
}

static void receive(void *arg)
{
    (void)arg;
    if (esp_sdr_init() || esp_sdr_rx_set_lpf(0) || esp_sdr_rx_set_gain(40) || scan_init()) {
        P("ERR\n");
        vTaskDelete(NULL);
        return;
    }
    char line[32];
    size_t len = 0;
    for (;;) {
        int c = sdr_console_getc();
        if (c < 0) {
            sdr_sleep_ms(1);
        } else if (c == '\n') {
            if (len < sizeof(line)) {
                line[len] = 0;
                command(line);
            }
            len = 0;
        } else if (len < sizeof(line)) {
            line[len++] = (char)c;
        }
    }
}

void app_main(void)
{
    sdr_os_init();
    if (xTaskCreatePinnedToCore(receive, "shadow", 16384, NULL, 5, NULL, 1) != pdPASS)
        P("ERR\n");
}
