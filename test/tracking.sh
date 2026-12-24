#!/bin/sh
# Host check against a prepared NoModem tree. Stub only the device boundaries.
set -eu
cd "$1"
temp=$(mktemp -d)
trap 'rm -f "$temp/sdkconfig.h" "$temp/esp_timer.h" "$temp/sdr_os.h" "$temp/fft.h" "$temp/check.c" "$temp/check"; rmdir "$temp"' EXIT
printf '#define CONFIG_LTE_PHY_ANY_CELL 1\n' > "$temp/sdkconfig.h"
printf '#include <stdint.h>\nint64_t esp_timer_get_time(void);\n' > "$temp/esp_timer.h"
cat > "$temp/sdr_os.h" <<'STUB'
#define SDR_CYCLES_PER_US 240
#define sdr_console_printf printf
#define pdPASS 1
int sdr_console_getc(void);
void sdr_os_init(void);
uint64_t sdr_cycles64(void);
void sdr_sleep_ms(uint32_t);
void sdr_sleep_us(uint32_t);
void vTaskDelete(void *);
int xTaskCreatePinnedToCore(void (*)(void *), const char *, int, void *, int, void *, int);
STUB
# Use the PC FFT provided by the pinned checkout.
sed -n '/^void fft1024_fwd(/,/^}/p' scripts/cell_tables.c > "$temp/fft.h"
cat > "$temp/check.c" <<'CHECK'
#include <assert.h>
#include "shadow.c"
#include "fft.h"

static uint64_t now = 24000000;
uint64_t sdr_cycles64(void) { return now; }
void sdr_sleep_us(uint32_t us) { now += us * SDR_CYCLES_PER_US; }
int sdr_phy_worker_start_on(int core) { return 0; }

int esp_sdr_rx_capture_at(enum esp_sdr_rate rate, size_t count, struct esp_sdr_rx_burst *b,
                          uint64_t at, uint32_t max_us, uint64_t *start)
{
    static uint32_t words[ESP_SDR_SAMPLES_MAX];
    uint32_t seed = 43;
    assert(rate == ESP_SDR_RATE_16MSPS && at > now && at - now <= max_us * SDR_CYCLES_PER_US);
    assert(at % (5 * cyc_ms) == cyc_ms * 9 / 2);
    cs_synth_words(words, count, 8000, 0, 0, 8000, 120, 10, &seed);
    b->words = words;
    b->count = count;
    *start = at;
    return 0;
}

int main(void)
{
    assert(scan_init() == 0);
    phase = now - 80 * cyc_ms;
    struct cell hits[6];
    int n = track(hits);
    for (int i = 0; i < n; ++i)
        if (!hits[i].weak && hits[i].pci == 0 && hits[i].layout == CS_FDD_NORMAL &&
            isfinite(hits[i].signal_db) && hits[i].signal_db < 0) return 0;
    return 1;
}
CHECK
main=apps/cell_scan/main
case $(uname) in
  Darwin) link=-Wl,-dead_strip ;;
  *) link=-Wl,--gc-sections ;;
esac
cc -O1 -ffunction-sections "$link" -I"$temp" -I"$main" -Icomponents/esp_sdr/include \
  -Icomponents/lte_phy -Icomponents/lte_phy/include "$temp/check.c" \
  "$main/pss.c" "$main/sss.c" "$main/synth.c" -lm -o "$temp/check"
"$temp/check"
