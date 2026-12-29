# PrismFlow

A lightweight, local Windows desktop RGB lighting controller and studio for HP OMEN native HID LampArray and OpenRGB keyboards.

## Desktop App (Windows)

On Windows with Node.js 22+ installed, build and launch the native desktop app (no lingering terminal window, dedicated standalone app window + System Tray controller):

```sh
npm ci --ignore-scripts
npm run build:app
```

Then double-click **PrismFlow.exe** (or **Start PrismFlow.cmd**, which builds `PrismFlow.exe` automatically on first run).

- **Default release on close:** Closing the PrismFlow window stops streaming, releases keyboard control cleanly, and exits.
- **Opt-in System Tray persistence:** Enable **Keep running in tray on close** (or toggle it from the tray icon) to keep HP OMEN or OpenRGB lighting running when the window closes. Right-click the tray icon anytime for live status, **Pause / Resume**, **Stop & Release Keyboard**, or **Quit**.
- **Web/Dev mode:** You can still run `npm start` and visit `http://127.0.0.1:5174` directly if developing in a browser.

Search by effect name or filter the animated thumbnails by category. Use the expand button beside the layout selector for a distraction-free preview. Press Escape to return. Swap the two colors with the arrow button. The background follows the selected palette. The system reduced-motion preference freezes decorative waves and thumbnails while keeping the keyboard preview interactive.

- Choose a simulated layout. Generic four-zone mode divides the board evenly. The OMEN 4 zones profile separates QWER and ASDF from the surrounding keys. The compact preview approximates the laptop's remaining boundaries. Physical numpad presses trigger the right zone.
- Select Ripple, then click or type on the preview. Key positions are processed in the focused page only. No global keyboard hook, text logging or remote service is used.
- Save and open versioned JSON presets for all 21 effects (`version: 1` remains 100% compatible; `version: 2` adds the optional **On typing** linear-RGB overlay). Presets omit the hardware layout so they can be reused across keyboards.
- **Two-layer linear-RGB mixer (`Base + On typing`):** Combine any base effect with an independent reactive typing color, strength, decay, and highlight-bounded blend mode (`Screen`, `Soft add`, `Max`, `Alpha`). Click **Violet + Ice** in Effect controls for the reference two-layer demo.
- **WASAPI Loopback Audio Beat Sync (`bin/AudioBeat.exe`, ~12 KB):** Zero-dependency Windows system audio loopback capture (no microphone permission, no recording) with a 512-point FFT, 8 logarithmic bands, and hysteresis bass-drop detection. Supports **Bass drop**, **Drop strobe**, **Spectrum bars**, and **Beat ripple** across both live preview and all connected keyboards (including 4-zone laptops and System Tray playback). Click **Music Drop** in Effect controls to test immediately.
- **Explicit Stop & Release handshake:** Stopping waits for positive HID release confirmation (`Releasing… → Released` or `Release unconfirmed`) and provides clear HP Gaming Hub handoff steps instead of claiming a vendor animation was restored. An optional PrismFlow fallback static color can be enabled before release.
- **Compiled key-down-only activity helper:** `npm run build:app` compiles `bin/KeyboardActivity.exe` (~6 KB) which reads only the 1-bit `RI_KEY_BREAK` flag to ignore key-up ghost pulses while never reading key codes, text, or window titles.
- **Unified backend OpenRGB streaming:** Both HP OMEN and OpenRGB keyboards now stream from the shared local daemon using identical timed-trace linear-RGB compositing, so OpenRGB continues smoothly while minimized or in the System Tray.
- Filter by Reactive, Sequences or Ambient. Reactive previews play once on selection. Click Trigger or tap the preview to replay. Compare Outward ripple, Inward ripple and Echo rings. Slash sweeps diagonally toward the longer side. A single zone can only pulse, and four zones flatten vertical detail.
- The sequence engine and ring profile are adapted from [fizz-rgb](https://github.com/MrSchrodingers/fizz-rgb) under MIT. See public/fizz.js and NOTICES.md.
- For video, use Import video and scrub to a clear frame. Click the keyboard corners starting at Esc, then top right, bottom right and bottom left in keyboard order. Preview video loops the whole clip and samples it locally through a perspective transform. Use a steady shot with no cuts. Reflections, hands and camera motion appear in the colors. This does not infer triggers, isolate LEDs or save the video as a JSON preset.

## Hardware support

PrismFlow combines native USB HID drivers (adapted from MIT and GPL-3.0 open-source hardware projects — see [NOTICES.md](NOTICES.md)) with the **OpenRGB SDK** to work across major laptop brands and external keyboards without vendor bloatware.

| Brand / Family | Protocol / Driver | Zones / Mode | Verification Status | Upstream Protocol Reference |
|---|---|---|---|---|
| **HP OMEN 16** (`0461:0003`) | Native HID LampArray (`hp-omen`) | 4 zones (QWER/ASDF inset map) | **Physically Verified** (HyperX OMEN 16-am2xxx) | USB-IF HID `0x59` / `ohman` |
| **Lenovo Legion 5 / 5 Pro / Slim / LOQ / IdeaPad Gaming** (`048D:C9xx`) | Native ITE HID (`lenovo-4zone`) | 4 zones (left → right) | Protocol Verified (unit-tested; community hardware testing open) | `4JX/L5P-Keyboard-RGB` & `LenovoLegionToolkit` (GPL-3.0) |
| **Lenovo Legion Pro 5 / 7 / Slim 7 / 9i Spectrum** (`048D:C9xx`) | Native Spectrum HID (`lenovo-spectrum`) | Per-key (auto-queried keymap + Aurora Sync) | Protocol Verified (unit-tested; community hardware testing open) | `BartoszCichecki/LenovoLegionToolkit` (GPL-3.0) |
| **ASUS ROG / Strix / Zephyrus / Flow / TUF** (`0B05`) | Native Aura HID (`asus-aura`) | Per-key (178 LEDs), 4 zones, or 1 zone (auto-probed) | Protocol Verified (unit-tested; community hardware testing open) | `seerge/g-helper` (GPL-3.0) |
| **MSI SteelSeries Per-Key** (`1038:1122`, GE/GS/GT/Stealth/Raider) | Native SteelSeries HID (`msi-steelseries-perkey`) | Per-key (113 keys across 4 regions) | Protocol Verified (unit-tested; community hardware testing open) | `Askannz/msi-perkeyrgb` (MIT) |
| **MSI Mystic Light** (`1462:156x/160x`) | Native Mystic Light HID (`msi-mystic`) | 4 zones + flash restore on Stop | Protocol Verified (unit-tested; community hardware testing open) | `blue0x1/mystickeys` (MIT) |
| **MSI SteelSeries 3-Zone** (`1770:FF00`) | Native SteelSeries HID (`msi-steelseries-3zone`) | 3 zones | Protocol Verified (unit-tested; community hardware testing open) | `blue0x1/mystickeys` (MIT) |
| **Acer Predator / Nitro (ENE KB5130)** (`0CF2:5130`) | Native ENE HID (`acer-ene-4zone`) | 4 zones | Protocol Verified (unit-tested; community hardware testing open) | `aaronparayil/RaptorSense` (GPL-3.0) |
| **Acer Predator Helios 16/18** (`04F2:0117/011A/0119`) | Native Chicony HID (`acer-ph16-perkey`) | Per-key (128-cell 22×6 grid) | Protocol Verified (unit-tested; community hardware testing open) | `aaronparayil/RaptorSense` (GPL-3.0) & `truesense` (MIT) |
| **Dell Alienware / G-Series** (`187C` / Darfon `0D62`) | Native AlienFX HID (`alienware-v4` / `alienware-v5`) | 4 zones / Darfon notebook RGB | Protocol Verified (unit-tested; community hardware testing open) | `T-Troll/alienfx-tools` (MIT) |
| **TongFang / XMG / Eluktronics / Gigabyte / Tuxedo / System76 / Maingear / Schenker** (`048D:6004/6006/6008/600B/CE00`) | Native ITE 8291r3 HID (`ite8291-perkey`) | Per-key (6×21 = 126 LEDs) | Protocol Verified (unit-tested; community hardware testing open) | `v4n6/itectl` (MIT) |
| **Razer Blade 14 / 15 / 16 / 17 / 18 / Stealth** (`1532`) | Native Razer HID (`razer-blade`) | 1 zone (MI_02 90-byte XOR protocol) | Protocol Verified (unit-tested; community hardware testing open) | `AmirMDEV/razer-lighting-switch` (MIT) |
| **Windows 11 Dynamic Lighting Keyboards** (HP Victus, Razer, Logitech, Surface, etc.) | Generic USB-IF HID LampArray (`hid-lamparray`) | Auto-detected (1-zone, 4-zone, or per-key up to 256 LEDs) | Protocol Verified (unit-tested; community hardware testing open) | USB-IF HID Usage Page `0x59` |
| **500+ Desktop & Laptop Keyboards** (Dell Alienware, Razer, Corsair, Logitech, Gigabyte, Clevo, QMK, etc.) | Local **OpenRGB SDK** (`127.0.0.1:6742`) | Matrix per-key / multi-zone | Verified (mocked + live SDK) | `openrgb-sdk` (MIT) |

### HP OMEN on Windows

If a rainbow keeps overwriting the selected effect, open OMEN Gaming Hub → HyperX OMEN 16 → Lighting → Proceed with basic lighting. Leave the backlight enabled and select static lighting. This removes this device from Light Studio until you reassign it. To reverse the change after stopping PrismFlow, choose Configure with OMEN Light Studio on the same page.

Select **Check zones** while connected to hold the reference colors until you select **Resume effect**. Expect red on QWER and ASDF, green around them, blue in the middle and white at the right.

The HP profile uses the report order gaming cluster, left surround, middle, right. The same computed colors drive the preview and the HID output. The zone centers are approximate. Native mode selects the OMEN layout automatically.

Choose **Connect keyboard** and then **Stream to HP OMEN · 4 zones**. The native adapter uses the installed OMEN Lighting virtual HID device (0461:0003, Lighting page 0x59, four lamps). It requires neither OpenRGB nor BIOS permissions. Tested on the HyperX OMEN 16-am2xxx. Other models may expose different interfaces.

Select Tidal wave to check continuous movement, then Outward ripple and press A or J in the focused tab. Use **Calibrate colors** below the controls if the colors differ. Pick what you see on the keyboard for each of the two tests. This corrects RGB channel permutations locally in your browser. It cannot repair mixed colors, reordered zones or competing lighting apps. If another controller overrides the effect, stop its keyboard animation first.

Stop streaming returns the lamp array to autonomous mode. The exact previous color cannot be read back. The 21 built-in OMEN effects continue when you switch tabs or minimize the browser. Keep the studio tab open. Video playback, calibration, zone checks and OpenRGB still require a visible tab. Closing the tab or stopping the stream ends the session. WebSocket disconnection or missed heartbeats release the controller. The driver worker also has a two-second timeout for lost frames. A forced server termination can prevent cleanup. The optional command `node tools/omen-live.mjs` runs a real keyboard test using Chrome. The ordinary test suite uses mock hardware.

### Background typing on Windows

For typing-only light, choose **Connect keyboard → Start typing ripple in all apps**. Wait for On, then switch to another app. A short cyan pulse spreads across the four zones, then fades to dim blue. To preview without background activity, visit http://127.0.0.1:5174/#typing and use the standard Stream button. Typing ripple waits for the first hit.

With the OMEN connected, select Outward ripple, then enable **React to typing in other apps** below the effect controls. Wait for the On indicator and switch to another app. This option starts off on each connection. Uncheck it or stop streaming to close the listener. A paused effect holds still. Solid and imported video do not react.

A local Windows PowerShell helper registers for keyboard notifications using Windows Forms. It ignores the message payload. It sends an anonymous pulse at most once per 140 ms. Repeats and releases can also pulse. No key names, typed text or application titles are collected. Background pulses start in the middle zone. Focused typing uses the mapped zone instead. If the helper is unavailable, built-in animations still run.

### Other keyboards

Run [OpenRGB](https://openrgb.org/) separately and start its SDK server on 127.0.0.1 port 6742. Check the [supported devices](https://openrgb.org/devices.html) and save your current lighting profile first. Close conflicting lighting controllers.

Connect keyboard scans only. Selecting a Stream button requests custom mode and sends RGB frames at up to about 15 Hz. Pause holds the current frame. Stop streaming or hide the tab to stop updates. Reapply the previous profile in OpenRGB to restore lighting.

Only OpenRGB keyboard controllers with LEDs are listed. Direct control must work in OpenRGB. The physical output follows the SDK LED count and matrix, falling back to linear order. The preview layout only changes the simulator. Matrix gaps, auxiliary LEDs and vendor-specific zone order may need calibration. This path is independent of the native HP adapter.

## Development

The optional Windows diagnostic `tools/Read-OmenLighting.ps1` uses the keyboard color table query documented in [OmenMon](https://github.com/OmenMon/OmenMon/tree/main/Hardware). It is separate from the studio and never writes settings. Windows denied access on the development laptop, so the response parser remains unverified.

Run `npm test` for engine and mocked SDK tests. With Chrome installed and the studio running, run `node smoke.mjs` for browser tests. Optionally append local MP4 paths to exercise sampling with approximate corners. The script captures a local studio.png before opening any files. Recordings and screenshots are excluded from Git.

- public/engine.js defines the normalized effect field, zone projection and video sampling.
- public/video.js handles browser decoding and four-corner mapping.
- public/app.js controls preview and output. The local bridge receives temporary device IDs, lighting parameters, focus state, in-page lighting zone triggers and manual RGB frames.
- playback.js uses ws to keep the local renderer alive. output-worker.js serializes blocking OMEN writes, so there is only one pending physical update at a time.
- hardware.js adapts [openrgb-sdk](https://github.com/mola19/openrgb-sdk). To add a backend, implement discovery, explicit selection, validated frame updates and invalidation on hardware changes. Keep mock tests for each layout.
- Local assets use [chroma.js](https://github.com/gka/chroma.js), [perspective-transform](https://github.com/jlouthan/perspective-transform), [Lucide](https://lucide.dev/) and [Inter](https://rsms.me/inter/).

## License

Project code uses AGPL-3.0-only. See LICENSE and NOTICES.md. Dependencies keep their upstream licenses. Review source provenance, compatibility and notice requirements before incorporating additional code. Keep the complete corresponding source available when distributing builds. This local development server is intended for loopback use only.




