# LTE Shadow with phase

If each receiver kept the phase of the LTE sync signal, could the instrument tell which way a person walked? Could it reject nearby passes better than a power dip does?

**Status** · This is a model. Nothing here was measured on hardware. No receiver has reported a complex sync value yet, and the detector in `web/signal.mjs` is unchanged.

## What the model says

A cell sends its primary sync signal (PSS) every 5 ms. One correlation per PSS gives 200 complex values per second. That covers ±100 Hz. A 0.5 s window resolves about 2 Hz.

A person at walking speed v shifts the scattered wave by at most 2v/λ. For 0.8 to 1.5 m/s this limit is 10 to 18 Hz at 1.84 GHz and 14 to 27 Hz at 2.69 GHz. If the ray lies in the door plane, the limit is v/λ, which is half of that.

Each receiver has its own oscillator, so a phase difference between the two receivers means nothing. Within one receiver, the static path carries the same oscillator as the person's echo. Remove the rotation of the static path and the echo stays as Doppler sidebands.

**The order of the Doppler signs does not give direction.** The scattered path shortens, then lengthens, on any straight walk. Doppler goes from positive to negative for in, out and passes. If the ray lies in the door plane, in and out give identical samples at one receiver.

**The mean Doppler can give direction, with a condition.** If the ray crosses the door plane at an angle, walking away from the tower shifts the mean below zero. You must know which side faces the tower, or label one crossing. An equal ray from the mirrored angle removes the effect.

**Two receivers give direction by order.** Put them 0.8 m apart along the walk. Each one sees its Doppler turn from positive to negative as the person passes its ray. Power dips have an order too, and they need no phase. The turn also works when interference fills the dip.

**Phase does not reject a pass.** A pass behind the receiver has the same Doppler track as a crossing in front of it. Only a constant phase and the shadow differ. The power dip must still decide that something blocked the ray, and it cannot tell how far away that was.

## Seeded results

```sh
node phase.mjs
```

Each row has 20 walks in and 20 walks out, seed 1000. The counts are correct directions. The dip method uses 20 powers per second and may give no answer. The Doppler methods always answer, so 20/40 is chance.

| Synthetic walk | Mean Doppler, one receiver | Doppler turn order, two receivers | Dip order, two receivers |
| --- | ---: | ---: | ---: |
| Crossing, ray in the door plane | 20/40 | 40/40 | 26/40, 0 wrong |
| Crossing, ray at 15° | 40/40 | 40/40 | 22/40, 0 wrong |
| Crossing, ray at 45° | 40/40 | 28/40 | 28/40, 0 wrong |
| Crossing, 30° and an equal ray at -30° | 19/40 | 40/40 | 4/40, 1 wrong |
| Crossing, 15°, 15 dB SNR | 40/40 | 34/40 | 22/40, 0 wrong |
| Crossing, 15°, 5 dB SNR | 30/40 | 24/40 | 27/40, 6 wrong |
| Pass 1 m behind the receivers, 15° | 40/40 | 40/40 | 0/40, 0 wrong |
| Pass 3 m away on the tower side, 15° | 40/40 | 24/40 | 31/40, 0 wrong |

In the last two rows nobody crossed. Both Doppler methods still answer. The dips stay silent behind the receivers, but a person who blocks the ray 3 m away also looks like a crossing.

The model uses 2.14 GHz, plane waves in a flat plan view, and one point scatterer of 1 m² with a Gaussian shadow. SNR is 25 dB per sync value unless the row says otherwise. Each oscillator has up to 2 ppm offset, up to 2 Hz/s drift and a small phase walk. These values are assumptions. A real person has limbs, a real room has many rays, and the 1 MHz PSS cannot separate them. Expect worse results.

## First hardware step

Use one ESP32-S3 and no person. The [pinned NoModem scanner](https://github.com/jonathanmuller/NoModem/blob/894ad5ba5fbcc533729b2a003d1a88e1adf56fc5/apps/cell_scan/main/pss.c#L186-L212) already computes complex PSS sums, then keeps only their power. Log a sequence number, the capture time in cycles, and the real and imaginary parts for every PSS. Keep the frequency correction and gain fixed. Band 1 (2110–2170 MHz) and band 7 (2620–2690 MHz) lie fully inside the tuning range. Band 3 is covered only above about 1842 MHz. Band 20 is out of range.

Record one minute with the room empty. Remove a linear drift from each 6 s window and look at the remaining phase. If it wanders by a radian within a second, or if values are missing, stop there. If it is quiet, walk a marked line and check for sidebands. Only then add the second receiver.

Two risks need that recording. The adapter polls every 80 ms today, and nobody has measured whether the board can keep up with 5 ms. LTE also lets a cell change the antenna port or precoding between PSS instances, which would look like phase jumps. This last point is from memory of the LTE specification and was not verified. Compare even and odd instances first. Cell reference signals on one port should avoid the problem, at the cost of a larger receiver.
