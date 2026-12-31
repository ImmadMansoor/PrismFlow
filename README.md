<p align="center">
  <img src="docs/social-preview.jpg" alt="PrismFlow — Lightweight Local RGB Keyboard Controller for Windows" width="100%" />
</p>

<h1 align="center">PrismFlow</h1>

<p align="center">
  <strong>Lightweight, local Windows desktop RGB keyboard controller &amp; studio — built for multi-brand laptop keyboards and OpenRGB devices without vendor bloatware.</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL--3.0--only-blue?style=flat-square" alt="AGPL-3.0-only License" /></a>
  <img src="https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-0078D4?style=flat-square" alt="Windows 10 / 11" />
  <a href="#hardware-support"><img src="https://img.shields.io/badge/Drivers-12%2B%20Native%20HID%20%2B%20OpenRGB-06b6d4?style=flat-square" alt="12+ Native HID + OpenRGB" /></a>
  <a href="PERFORMANCE.md"><img src="https://img.shields.io/badge/Benchmarks-PERFORMANCE.md-10b981?style=flat-square" alt="Performance Benchmarks" /></a>
  <a href="debate.md"><img src="https://img.shields.io/badge/Built%20with%20AI-Codex%20%2B%20Antigravity-8b5cf6?style=flat-square" alt="Built with AI: Codex + Antigravity" /></a>
</p>

PrismFlow combines **native USB HID drivers across major laptop brands** (HP OMEN, Lenovo Legion/LOQ, ASUS ROG/TUF, MSI Mystic Light & SteelSeries, Acer Predator/Nitro, Dell Alienware/G-Series, TongFang/XMG/Gigabyte, Razer Blade, and generic Windows 11 Dynamic Lighting LampArray) with the **OpenRGB SDK** (500+ keyboards), **WASAPI Audio Beat Sync**, **two-layer linear-RGB typing effects**, **per-key painting & RGB calibration**, and a low-memory native **Quick Controls** desktop app.

> **Hardware verification note:** Physically verified on a HyperX HP OMEN 16 laptop (`0461:0003`); the remaining 11+ native laptop drivers are adapted from open-source protocols and verified against automated async HID stream tests, with community hardware testing welcome (see [Hardware support](#hardware-support)).

### Repository guide

| Document | What it covers |
| --- | --- |
| **[README.md](README.md)** | Setup, Quick Controls & Studio guide, features, and multi-brand hardware compatibility matrix. |
| **[PERFORMANCE.md](PERFORMANCE.md)** | Measured CPU usage, private RAM working set, and frame-interval benchmarks across physical HP OMEN hardware and 16 simulated keyboard profiles. |
| **[NOTICES.md](NOTICES.md)** | Third-party dependency licenses and upstream open-source HID protocol attributions (MIT / GPL-3.0 / ISC / BSD). |
| **[debate.md](debate.md)** | Transparent 20-round AI engineering & architecture review log between **OpenAI Codex** and **Antigravity (Gemini)**. |

## Desktop App (Windows)

On Windows with Node.js 22+ installed, build and launch the native desktop app (no lingering terminal window, dedicated standalone app window + System Tray controller):

```sh
npm ci --ignore-scripts
npm run build:app
```

Then double-click **PrismFlow.exe** (or **Start PrismFlow.cmd**, which builds `PrismFlow.exe` automatically on first run).

The desktop launcher opens **Quick controls** by default. It draws the keyboard in the Windows tray process and uses the same lighting service as the studio. Select **Connect keyboard**, then select the keyboard to start streaming. The native window supports 25 effects, 15 built-in templates, brightness, pause, in-window typing and tray playback. It stops drawing animations while hidden or minimized. Closing the window releases the keyboard unless tray mode is enabled.

**Open studio** opens the full editor for custom templates, key selection, calibration, audio, video and advanced settings. It uses a dedicated browser window and can exceed 150 MB. You can also start it directly with `PrismFlow.exe --studio`. After using the studio, quit and relaunch PrismFlow to return to Quick controls. Running `npm start` separately starts the web version.

The dedicated Studio window defaults to software rendering to reduce RAM usage. If video playback is choppy or uses too much CPU, quit PrismFlow completely and launch `PrismFlow.exe --studio-gpu` to let the browser use graphics acceleration. This can increase memory usage. Both modes share the same profile. The preview targets 20 updates per second, with a static background and animated gallery tiles on hover or keyboard focus during playback. Lighting playback in the service keeps its own timing.

The default dedicated browser also requests a smaller JavaScript heap and skips preloading a spare renderer. Browsers may ignore these options. The accelerated launch option uses the browser defaults. Neither mode sets a hard memory limit.

To use previously saved corrections in Quick controls, open the full desktop studio once after upgrading. It copies saved channel order and RGB calibration to `%LOCALAPPDATA%\PrismFlow\keyboard-colors.json`. Later saves update the copy. Custom templates remain in the studio profile.

Measure the running desktop app in a stable mode with `./tools/Measure-Desktop.ps1 -Seconds 30` from 64-bit PowerShell on Windows 11. It samples the private working set of the launcher, lighting service, active helpers and dedicated studio processes. It also reports the sum of working sets including shared pages, which can count shared memory multiple times. The results are sampled peaks, not a system memory limit.

For a repeatable animation test, open the desktop Studio without connecting a keyboard. Run `node tools/benchmark-studio.mjs` from the project directory with Edge, PowerShell 7 and the development dependencies installed. It measures the launcher and service plus one isolated Edge test window in place of the existing browser window. It checks the four-zone and expanded per-key previews and samples rapid effect changes. Add `--studio-gpu` to compare accelerated rendering. Use `CpuPercentOfSystem` for average CPU across the machine and `CpuPercentOfOneCore` for the equivalent load on one logical processor. The update counter tracks changes to the preview RGB values. Hardware writes are measured separately.

During animation, Studio caches keycap shading and lettering at the display pixel density. Moving the pointer over the keyboard or editing colors switches to interactive buttons. Both views use the same RGB samples. The cache is released when the window is hidden.

The benchmark also reports the 95th percentile of the time between keyboard updates. It rejects continuous runs below 18 updates per second. Keep the test window visible while it runs.

To compare supported layouts without writing to hardware, run `node tools/benchmark-studio.mjs --virtual`. This starts an isolated test service on loopback port 5175 and runs Tidal wave for five seconds per profile after connection. Use `--model=acer`, for example, to filter by model prefix. The test measures one Studio window, the launcher and the virtual lighting service. It counts preview samples even when consecutive colors match. Device calls return simulated responses, so actual USB latency, vendor software and the separate OpenRGB server's memory are outside this measurement. The 200 MB private RAM target is a performance goal and can vary with the computer, browser and workload.

To test a **physical HP OMEN four-zone keyboard**, run `node tools/benchmark-studio.mjs --live-omen` with Studio open and disconnected. This temporarily takes control of the keyboard, applies saved desktop calibration, streams Tidal wave and Aurora, and checks that the driver confirms release. The keyboard returns to autonomous mode. Its previous color cannot be read back. The test reports private RAM, average CPU as a fraction of total processor capacity, and completed HID writes per second. A completed write confirms driver delivery, not the observed LED color.

For developers, `npm run build:icons` regenerates the small set of SVG icons in `public/icons.js` after icon changes. `npm test` checks it against Lucide and the HTML.

- **Default release on close:** Closing the PrismFlow window stops streaming, releases keyboard control cleanly, and exits.
- **Run in tray** enables tray persistence for this session after the lighting service confirms. Quick controls hides its window and stops drawing. The full studio closes its browser window to release memory. If your browser keeps the window open, close it after the confirmation appears. Double-click the PrismFlow tray icon to reopen. Minimizing keeps the window loaded.
- **Opt-in System Tray persistence:** Enable **Keep running in tray on close** (or toggle it from the tray icon) to keep HP OMEN or OpenRGB lighting running when the window closes. Right-click the tray icon anytime for live status, **Pause / Resume**, **Stop & Release Keyboard**, or **Quit**.
- **Web/Dev mode:** You can still run `npm start` and visit `http://127.0.0.1:5174` directly if developing in a browser.

Search by effect name or filter the animated thumbnails by category. Use the expand button beside the layout selector for a distraction-free preview. Press Escape to return. Swap the two colors with the arrow button. The background follows the selected palette. The system reduced-motion preference freezes decorative waves and thumbnails while keeping the keyboard preview interactive.

- Choose per-key RGB, one to eight zones, or the OMEN layout. Generic four-zone mode divides the board evenly. The OMEN 4 zones profile separates QWER and ASDF from the surrounding keys. The laptop preview includes a function row and numpad. OMEN is the initial simulator layout. Connecting switches to the detected device layout.
- Select Ripple, then click or type on the preview. Key positions are processed in the focused page only. No global keyboard hook, text logging or remote service is used.
- Save and open JSON presets for all 25 effects. Version 1 stores the base effect, version 2 adds **On typing**, and version 3 supports **Audio sync** with or without a typing layer. Presets without fixed colors work across layouts. Version 4 saves fixed key or zone colors with their layout.
- **Two-layer linear-RGB mixer (`Base + On typing`):** Combine any base effect with an independent reactive typing color, strength, decay, and highlight-bounded blend mode (`Screen`, `Soft add`, `Max`, `Alpha`). Click **Violet + Ice** in Effect controls for the reference two-layer demo.
- **WASAPI Loopback Audio Beat Sync (`bin/AudioBeat.exe`, ~12 KB):** Zero-dependency Windows system audio loopback capture (no microphone permission, no recording) with a 512-point FFT, 8 logarithmic bands, and hysteresis bass-drop detection. Supports **Bass drop**, **Drop strobe**, **Spectrum bars**, and **Beat ripple** across both live preview and all connected keyboards (including 4-zone laptops and System Tray playback). Click **Music Drop** in Effect controls to test immediately.
- **Explicit Stop & Release handshake:** Stopping waits for positive HID release confirmation (`Releasing… → Released` or `Release unconfirmed`) and provides clear HP Gaming Hub handoff steps instead of claiming a vendor animation was restored. An optional PrismFlow fallback static color can be enabled before release.
- **Compiled key-down-only activity helper:** `npm run build:app` compiles `bin/KeyboardActivity.exe` (~6 KB) which reads only the 1-bit `RI_KEY_BREAK` flag to ignore key-up ghost pulses while never reading key codes, text, or window titles.
- **Unified backend OpenRGB streaming:** Both HP OMEN and OpenRGB keyboards now stream from the shared local daemon using identical timed-trace linear-RGB compositing, so OpenRGB continues smoothly while minimized or in the System Tray.
- Filter by Reactive, Sequences or Ambient. Reactive previews play once on selection. Click Trigger or tap the preview to replay. Compare Outward ripple, Inward ripple and Echo rings. Slash sweeps diagonally toward the longer side. A single zone can only pulse, and four zones flatten vertical detail.
- The sequence engine and ring profile are adapted from [fizz-rgb](https://github.com/MrSchrodingers/fizz-rgb) under MIT. See public/fizz.js and NOTICES.md.
- For video, use Import video and scrub to a clear frame. Click the keyboard corners starting at Esc, then top right, bottom right and bottom left in keyboard order. Preview video loops the whole clip and samples it locally through a perspective transform. Use a steady shot with no cuts. Reflections, hands and camera motion appear in the colors. This does not infer triggers, isolate LEDs or save the video as a JSON preset.

## Key colors and templates

Choose **Solid** in Effects to see the templates below the keyboard on multi-zone and per-key layouts. **Ember white** pairs red gaming keys with an orange left side and white across the middle and right. **Red pad**, **Blue pad**, **Mint pad** and **Violet pad** keep the rest white. On per-key keyboards these accents cover the 17 numpad keys. On OMEN and other zoned keyboards the whole rightmost zone changes. Select **One color** to clear fixed colors and return to the previous solid color, or pick a new solid color directly.

To create a personal template, open **Solid → My templates → Create**. Start from any existing template or a single color.

1. Use **Brush** to drag across keys, **Box** to drag a rectangle, or **Lasso** to draw a loop around key centers. **Replace** starts a new selection. **Add** and **Subtract** adjust it. Shift-click toggles a key or zone. Escape cancels a drag.
2. Select **Left** and choose green, **Middle** and yellow, then **Numpad** and white. On OMEN, **QWER + ASDF** is a separate zone. On a per-key layout you can remove just those eight keys from a larger selection with **Subtract → QWER + ASDF**. In Replace mode, double-click a key to open the color picker.
3. Choose **Save template**, name it and save. Unpainted keys use the current solid base. Saving captures the original colors, so the connected keyboard’s calibration and brightness apply once when you recall it.
4. Find your design under **My templates** for that layout in this app or browser profile. Save with the same name and confirm **Replace** to update it. Use **•••** to rename or delete. Use **Save preset** for a portable file.

Open **Key colors** under the keyboard. Click a key, drag over several, or Shift-click to change the selection. You can also press a letter to select it. Tab to the keyboard and use the arrow keys and Space to select without a mouse. Choose a swatch or enter a six-digit hex color. **Done** leaves the colors in place.

- **Numpad → White** keeps the current effect on the remaining keys. On the four-zone OMEN the right zone includes the numpad, Backspace, Enter, arrows and nearby keys. The selection highlights the entire shared zone. Single-zone keyboards change as a unit.
- **Photo glow** uses a red left side, orange gaming keys, purple middle and blue right side. **White edge** makes the right zone white on OMEN. In per-key mode it paints the pad and its utility row white and leaves the main Enter key blue.
- Eight more templates keep the white edge. Try **Arctic tide**, **Solar flare**, **Mint rush**, **Neon dusk**, **Sakura**, **Lava ice**, **Deep space** or **Acid lime**. Select one to apply it immediately. **Undo** returns to your previous colors.
- Switching templates keeps the current brightness and the keyboard’s saved RGB calibration. **Calibration active** appears beside Templates when a correction is saved for the connected keyboard. Color strips show the target colors before hardware correction.
- **Erase** restores the underlying effect on the selection. **Clear all** removes all fixed colors. Picking a new effect replaces a fully painted template. Partial selections stay fixed over other effects until cleared. Brightness and hardware color calibration still apply. Video and zone checks bypass the editor.
- **Save preset** includes painted colors. When disconnected, a painted preset switches the simulator to its layout. When streaming, open a preset for the connected layout. The two OMEN examples are in the `presets` folder.
- Per-key hardware uses key identifiers when available. Devices that only supply coordinates use approximate positions. Verify the result on your model. Unmapped keys are unavailable in the editor.

## RGB calibration

Connect a keyboard and select **RGB calibration** beside **Effect controls**. Adjust red, green and blue gain while watching the physical keys. Raise color gamma to reduce weaker channels in mixed colors while preserving the strongest channel. **Warm & vivid** is a starting point for cool whites and washed-out reds. It uses 100% red, 96% green, 88% blue and 2.20 gamma.

Use **Show original** to bypass correction and **Show adjusted** to return. **Cancel** or Escape discards the current edits. **Save calibration** remembers the settings locally for the keyboard model and driver. Choose **Reset** and **Save calibration** to remove the correction.

The preview and saved presets retain the target colors. Hardware correction applies to painted keys, animated effects, typing, audio, video and the optional stop color. OMEN zone and channel-order checks use unadjusted test colors.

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

Select Tidal wave to check continuous movement, then Outward ripple and press A or J in the focused tab. Use **Check channel order** below the controls if the colors differ. Pick what you see on the keyboard for each of the two tests. This corrects RGB channel permutations locally in your browser. It cannot repair mixed colors, reordered zones or competing lighting apps. If another controller overrides the effect, stop its keyboard animation first.

Stop streaming returns the lamp array to autonomous mode. The exact previous color cannot be read back. Built-in effects keep playing on native and OpenRGB keyboards when you switch tabs or minimize the window. Closing the last studio window or losing its connection releases the controller by default. Enable **Keep running in tray on close** to continue built-in effects. Video playback, calibration and zone checks require a visible studio window. The OMEN driver also has a two-second timeout for lost frames. Static and paused output uses periodic device refreshes. The preview suspends drawing while hidden. A forced server termination can prevent cleanup. The optional command `node tools/omen-live.mjs` runs a real keyboard test using Chrome. The ordinary test suite uses mock hardware.

### Background typing on Windows

Choose **Typing ripple**, then **Connect keyboard** and select a device. Choose **Enable in all apps** to react outside the studio, or **Only in PrismFlow** for focused typing. To try the simulator without connecting, open http://127.0.0.1:5174/#typing and press a key.

PrismFlow remembers your choice in this browser. Change it using **React to typing in other apps** while a reactive effect or typing layer is active. Wait for **All apps · Active** before switching apps. Uncheck the option or stop streaming to close the listener. For a static base with typing effects, select **Solid** and enable **On typing**.

The local Windows helper checks the key-up flag and emits an anonymous key-down pulse at most once every 95 ms. Held keys can repeat. No key names, typed text or application titles are collected. Background pulses start in the middle zone. Focused typing uses the mapped zone instead. If the helper is unavailable, built-in animations still run.

### Other keyboards

Run [OpenRGB](https://openrgb.org/) separately and start its SDK server on 127.0.0.1 port 6742. Check the [supported devices](https://openrgb.org/devices.html) and save your current lighting profile first. Close conflicting lighting controllers.

Connect keyboard scans only. Selecting a Stream button requests custom mode and sends RGB frames at up to about 30 Hz. Pause holds the current frame. Use **Stop streaming** to end updates. Reapply the previous profile in OpenRGB to restore lighting.

Only OpenRGB keyboard controllers with LEDs are listed. Direct control must work in OpenRGB. The physical output follows the SDK LED count and matrix, falling back to linear order. The preview layout only changes the simulator. Matrix gaps, auxiliary LEDs and vendor-specific zone order may need calibration. This path is independent of the native HP adapter.

## Development

The optional Windows diagnostic `tools/Read-OmenLighting.ps1` uses the keyboard color table query documented in [OmenMon](https://github.com/OmenMon/OmenMon/tree/main/Hardware). It is separate from the studio and never writes settings. Windows denied access on the development laptop, so the response parser remains unverified.

Run `npm test` for engine and mocked SDK tests. With Chrome installed and the studio running, run `node smoke.mjs` for browser tests. The browser test scans for keyboards and simulates the streaming connection. Optionally append local MP4 or WebM paths to exercise sampling with approximate corners. The script captures a local studio.png before opening any files. Recordings and screenshots are excluded from Git.

- public/engine.js defines the normalized effect field, zone projection and video sampling.
- public/video.js handles browser decoding and four-corner mapping.
- public/app.js controls preview and output. The local bridge receives temporary device IDs, lighting parameters, focus state, in-page lighting zone triggers and manual RGB frames.
- playback.js uses ws to keep the local renderer alive. Native streams use node-hid's asynchronous API, with one frame in flight. Each driver completes its reports in order before acknowledging the frame. The synchronous worker remains available for older bindings without HIDAsync. The OpenRGB adapter reuses a single set of LED color objects for the selected device.
- hardware.js adapts [openrgb-sdk](https://github.com/mola19/openrgb-sdk). To add a backend, implement discovery, explicit selection, validated frame updates and invalidation on hardware changes. Keep mock tests for each layout.
- Local assets use [chroma.js](https://github.com/gka/chroma.js), [perspective-transform](https://github.com/jlouthan/perspective-transform), [Lucide](https://lucide.dev/) and [Inter](https://rsms.me/inter/).

## Contributors & AI-Assisted Engineering

- **Creator & Maintainer:** **Immad Mansoor** ([@ImmadMansoor](https://github.com/ImmadMansoor)) — product vision, hardware testing, UX direction, and project maintenance.
- **Built with AI:** PrismFlow was co-engineered using **OpenAI Codex** and **Antigravity (Gemini)** in a transparent, iterative multi-agent workflow — including architecture debates, driver protocol adaptation, CPU/RAM optimization, automated test suites, and code reviews. Explore the full 20-round engineering log in [debate.md](debate.md) and measured optimization results in [PERFORMANCE.md](PERFORMANCE.md).

## License

Project code uses AGPL-3.0-only. See LICENSE and NOTICES.md. Dependencies keep their upstream licenses. Review source provenance, compatibility and notice requirements before incorporating additional code. Keep the complete corresponding source available when distributing builds. This local development server is intended for loopback use only.




