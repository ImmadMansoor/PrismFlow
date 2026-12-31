# Full Studio CPU and RGB playback checks

All measurements came from one Windows HP OMEN with 16 logical processors. Each run counted the launcher, lighting service and one isolated 1320 × 860 Edge Studio window using the desktop software rendering settings. CPU is the average percentage of total system capacity. RAM is the sampled private working set in decimal MB, excluding shared pages. Power state, processor speed, scaling, foreground activity and window size affect these figures.

## Physical HP OMEN four-zone keyboard

The two effects used saved RGB gains of 100%, 96% and 88% and gamma 2.2. Each measurement lasted 14 seconds.

| Effect | Original CPU | Optimized CPU, run 1 | Optimized CPU, run 2 | Highest optimized private RAM |
| --- | ---: | ---: | ---: | ---: |
| Tidal Wave | 2.47% | 2.09% | 0.93% | 194.8 MB |
| Aurora | 2.78% | 2.20% | 1.20% | 197.3 MB |

All runs averaged 20 preview updates and 8 completed keyboard writes per second. The 95th percentile preview interval stayed at 51 ms. The driver confirmed release after each two-effect pass. The second optimized pass included skipping unchanged key banks. The variation between runs is large enough that the timing data alone cannot isolate the savings from that change.

## Simulated keyboards

Each row covers a five-second Tidal Wave sample with a virtual device and the real playback logic. Both passes produced 20 preview samples per second on all 16 profiles. After optimization the 95th percentile interval was 51–52 ms. The write counts below are simulated. They exclude real USB latency, vendor utilities and any separate OpenRGB server. Differences between rows do not establish a ranking of laptop hardware.

| Simulated profile | Original CPU | Optimized CPU | Optimized peak MB | Simulated writes/s after |
| --- | ---: | ---: | ---: | ---: |
| Lenovo 4-zone | 2.74% | 0.93% | 187.7 | 21.7 |
| Lenovo Spectrum 108 | 2.22% | 1.02% | 193.5 | 21.6 |
| Acer ENE 4-zone | 2.69% | 1.00% | 191.3 | 21.6 |
| Acer PH16 per-key 128 | 4.41% | 0.95% | 192.7 | 21.7 |
| MSI Mystic 4-zone | 4.95% | 0.98% | 192.4 | 16.2 |
| MSI SteelSeries 3-zone | 5.80% | 0.89% | 189.7 | 21.5 |
| MSI SteelSeries per-key 113 | 5.41% | 0.81% | 191.2 | 21.5 |
| ASUS Aura single zone | 4.09% | 0.88% | 191.8 | 18.0 |
| ASUS Aura 4-zone | 4.49% | 1.03% | 191.5 | 21.6 |
| ASUS Aura per-key 178 | 4.88% | 1.23% | 191.2 | 21.6 |
| Alienware v4 4-zone | 4.95% | 0.98% | 190.4 | 21.4 |
| Alienware v5 4-zone | 4.78% | 1.05% | 190.4 | 21.7 |
| ITE8291 per-key 126 | 5.19% | 0.78% | 187.6 | 21.5 |
| Razer Blade single zone | 4.82% | 1.09% | 190.4 | 19.4 |
| HID LampArray 256 | 5.53% | 1.24% | 188.1 | 21.5 |
| OpenRGB 120 | 5.13% | 0.98% | 191.0 | 21.6 |

## Reproducing the checks

See [the benchmark instructions](README.md) for prerequisites. Start Full Studio disconnected. Run `node tools/benchmark-studio.mjs --virtual` for simulated devices. On a physical HP OMEN four-zone keyboard, `node tools/benchmark-studio.mjs --live-omen` temporarily controls the lights, then releases them to autonomous mode. The previous lighting cannot be read back.

The optimized preview reuses shading and lettering while the keyboard is animating. Hovering over the keys or editing them activates the interactive buttons, which can use more CPU. The keyboard service still controls its own write timing. Automated checks compare per-key RGB results across all 25 effects against the uncached calculation. A separate screen test sampled key borders at four viewport widths and at 100%, 125%, 150% and 200% display scaling. Each channel was within one level of the target border blend. Physical LED appearance was outside the scope of these timing and rendering checks.
