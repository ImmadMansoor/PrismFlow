# PrismFlow

A local RGB studio for experimenting with a single effect on different keyboard layouts. Early prototype for Node.js 22+ and a current desktop browser.

## Start

On Windows with dependencies installed, double-click Start PrismFlow.cmd. For a fresh checkout use these commands.

```sh
npm ci --ignore-scripts
npm start
```

Visit http://127.0.0.1:5174 and keep the server running. Ctrl+C stops the server.

Search by effect name or filter the animated thumbnails by category. Use the expand button beside the layout selector for a distraction-free preview. Press Escape to return. Swap the two colors with the arrow button. The background follows the selected palette. The system reduced-motion preference freezes decorative waves and thumbnails while keeping the keyboard preview interactive.

- Choose a simulated layout. Generic four-zone mode divides the board evenly. The OMEN 4 zones profile separates QWER and ASDF from the surrounding keys. The compact preview approximates the laptop's remaining boundaries. Physical numpad presses trigger the right zone.
- Select Ripple, then click or type on the preview. Key positions are processed in the focused page only. No global keyboard hook, text logging or remote service is used.
- Save and open versioned JSON presets for all 20 effects. Presets omit the hardware layout so they can be reused. The first six preset IDs remain compatible with v0.1.
- Filter by Reactive, Sequences or Ambient. Reactive previews play once on selection. Click Trigger or tap the preview to replay. Compare Outward ripple, Inward ripple and Echo rings. Slash sweeps diagonally toward the longer side. A single zone can only pulse, and four zones flatten vertical detail.
- The sequence engine and ring profile are adapted from [fizz-rgb](https://github.com/MrSchrodingers/fizz-rgb) under MIT. See public/fizz.js and NOTICES.md.
- For video, use Import video and scrub to a clear frame. Click the keyboard corners starting at Esc, then top right, bottom right and bottom left in keyboard order. Preview video loops the whole clip and samples it locally through a perspective transform. Use a steady shot with no cuts. Reflections, hands and camera motion appear in the colors. This does not infer triggers, isolate LEDs or save the video as a JSON preset.

## Hardware support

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




