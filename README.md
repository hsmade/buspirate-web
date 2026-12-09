# Bus Pirate Workbench

A local-first Vue 3 hardware workbench for Bus Pirate 5, using the firmware terminal over Web Serial. No cloud, CDN, backend or runtime Node.js dependency. Built with Vite, Vue, xterm.js and Lucide icons; custom responsive styling.

## Develop

Use Node.js 20.19+ or 22.12+.

```sh
npm ci
npm run dev
npm test
npm run build
```

## Run from the Bus Pirate storage

Build, then copy `dist/index.html` into a folder such as `WORKBENCH` on the exposed USB storage. The production HTML includes all JavaScript, CSS and icons. Open it in desktop Chrome or Edge. Local-file Web Serial availability varies by browser policy; the UI checks capability. If blocked, serve that folder on localhost (for example `python3 -m http.server 8080 --bind 127.0.0.1`) and open http://localhost:8080. The board exposes storage, not an HTTP server. No Node installation is needed to open the built file.

Connect the **terminal CDC serial interface**, not the second binary interface. Both may appear with identical device labels. Close other terminal apps first. Connection only opens the port; press Enter to request a prompt. If no prompt appears, disconnect and select the other port. Nothing is sent automatically on connection.

## Workflows

* Overview with connection status and protocol shortcuts.
* Bus explorer: mode setup, typical pin reference, common bus transaction builder, 7-bit I2C register reads with repeated START, scan commands, power and pull-up controls.
* Firmware configuration is interactive: settings and replies are shown in the console. No fixed menu indices or timed menu-answer scripts.
* Toolbox includes mode-specific discovery, flash, UART bridge, GPS, smart cards, infrared, JTAG/SWD discovery, frequency/PWM, voltage measurements, storage, scripting and system commands. Device helpers start with firmware help so options match the installed firmware.
* Console uses xterm.js for VT100/ANSI emulation with true color, cursor positioning, scroll regions, keyboard editing and automatic cursor-position replies. It provides arbitrary firmware commands and menu replies, empty-line defaults, Ctrl+C, plain-text transcript export and raw ANSI export. This is the compatibility path for every installed command, including commands added by future firmware.
* Recipe notebook stores commands locally and executes each line explicitly. Export JSON to preserve recipes independently of browser storage. There is no automatic script playback or automatic destructive command execution.

## Coverage and limitations

This is a usable first implementation, not a fully validated graphical replacement for every Bus Pirate function. Guided UI covers the common operations above. All terminal-accessible functions can be invoked in the console; many advanced functions use firmware help/menus rather than bespoke graphical forms. Mode selection in the builder is a requested mode, not proof of device state; last observed prompt is displayed separately. Power/pull-up state is never guessed; it is available as live telemetry when the second BPIO2 port is connected. Verify results in the firmware output.

The Logic analyzer view implements SUMP captures and digital waveforms. The Scope view plots slow BPIO2 ADC snapshots. Native high-speed analog scope streaming, follow-along logic capture, protocol decoders, automatic flash-image upload/download, and browser replacements for flashrom/AVRDUDE/AnalysIR are not implemented. Pin tables are typical references and require checking against current mode/submode help. Not all firmware builds contain every listed mode or helper.

No real board was available during development. Automated checks cover byte validation, I2C wire addressing, ANSI fragmentation and disconnected transport behavior. Hardware smoke tests still needed: choose terminal CDC, read `i` and `help`, enter each mode, follow prompts, read voltage report, transact with known targets, unplug/reconnect, and verify power operations with a meter. Do not treat connection or command dispatch as confirmation of an electrical state.

## References

* [Official command reference](https://docs.buspirate.com/docs/command-reference/commands/)
* [Bus syntax](https://docs.buspirate.com/docs/command-reference/syntax/)
* [Web Serial API](https://developer.chrome.com/docs/capabilities/serial)

Command spelling and available options come from firmware; use `help`, `help mode`, or `<command> -h` as the source of truth.

## Live pin monitor / two-port operation

In the terminal, run `binmode` and select **BPIO2 flatbuffer interface** by its displayed name (menu indices vary). Keep that terminal connection open. Click **Connect second port** and select the binary CDC interface of the same board. The status reader sends COBS-framed FlatBuffers v2 `StatusRequest` packets at 1 Hz with at most one outstanding request; it never sends configuration or bus data requests. No automatic binmode changes are made.

The persistent monitor displays IO0–IO7 ADC voltages, reported digital levels and directions, actual firmware pin labels, VOUT/VREF, measured current, PSU state, configured current limit, pull-ups, mode and supply fault status. Readings are marked stale after 3.5 seconds, when paused, or after disconnect. Timeout pauses requests; finish the BPIO2 configuration prompts and use Retry / resume, or reconnect. Unsupported firmware/incorrect binary ports produce an error rather than invented measurements. Browser permission must be granted separately for both ports. Identical port names and multiple boards require careful manual selection.

These are sampled pin states, not a logic analyzer trace. ADC sweeps take milliseconds and status processing can affect timing-sensitive workloads. Pause monitoring during those operations or when switching the binary interface for external clients. The monitor only accepts BPIO2 version 2 status responses with eight ADC values. Pin directions and digital levels are shown as reported by firmware, whose implementation may vary by hardware revision.

Schema provenance: `bpio.fbs` is copied from [official firmware main](https://github.com/DangerousPrototypes/BusPirate5-firmware/blob/main/bpio.fbs) on 2026-12-09; see that repository for its licensing. The JS wire adapter documents the field indices and uses the FlatBuffers runtime for requests, with bounds-checked status decoding. Tests include synthetic schema fixtures, COBS boundary cases, malformed packets, and polling backpressure. Hardware validation of simultaneous terminal commands and BPIO2 polling remains required.


### Second-port timeout troubleshooting

BPIO2 leaves the terminal unlocked, so simultaneous terminal and binary connections are supported. Both browser connections explicitly assert USB DTR (host ready); the monitor resets its pause state on reconnect. A timeout only means no valid status reply arrived. It does not prove that BPIO2 is selected incorrectly or that two-port operation is unsupported.

1. Open Console, run `binmode`, select **BPIO2 flatbuffer interface**, and finish any save/configuration questions until the ordinary bus prompt returns.
2. Select the other CDC port of the same Bus Pirate in the monitor. Binary-mode service may be delayed while firmware is waiting in an interactive terminal menu.
3. If the monitor times out, check the received-byte diagnostic. Zero bytes suggests no response/incorrect port, inactive binary mode, or firmware still busy. Partial frames suggest a different binary stream or an incomplete reply. Click **Retry / resume** after correcting setup; an expired read-only status request is resent.
4. If it still fails, collect terminal `i` and the `binmode` menu/current selection to identify the installed firmware. Do not select legacy BBIO for this monitor.

Transport regression tests use independent mocked terminal and binary ports and cover DTR ordering, timeout/reconnect, retry, fragmented responses, and releasing ports after setup failure. Passing these tests does not substitute for checking your board's installed firmware.


## Terminal compatibility and display

The [official quick setup guide](https://docs.buspirate.com/docs/tutorial-basics/quick-setup/) recommends Tera Term with VT100 terminal ID, an 80×24 grid, 115200 baud, 8N1, CR newlines and local echo disabled. The browser uses xterm.js configured with the same grid and serial settings. Enter sends CR; received CR/LF sequences are preserved. Firmware controls the echo and line editing. ANSI 16/256/true-color output, cursor save/restore, cursor positioning, clearing, scroll regions and status-toolbar updates are rendered directly from the serial stream. No terminal output is interpreted as HTML.

The exact firmware revision supplied during testing (`93f3b9c`) detects VT100 using `ESC 7`, `CSI 999;999 H`, `CSI 6 n`, `ESC 8`. The terminal answers the cursor-position report with `ESC [24;80R`, including while the Console page is hidden. To re-detect an existing ASCII session, click **Detect VT100 / redraw**, which sends the documented `cls` command. If the device's saved configuration disables colors, use its `c` menu to enable ANSI color/status-toolbar settings. The app does not silently rewrite those preferences.

Click the terminal to type or use keyboard history, arrows, Backspace and Ctrl+C. The separate command field is also available. The grid stays at 80×24 across viewport sizes; narrow screens scroll the terminal horizontally rather than report a tiny screen to the firmware. Raw **Export ANSI** preserves escape sequences for replay; **Export** produces a cleaned text transcript. The emulator remains mounted across page switches so it can always answer firmware terminal queries.

The pin monitor is the first section under the main header and uses `position: sticky; top: 0`. Its space stays reserved at the page top, and it remains visible as content scrolls. Values use 24px type with stronger contrast; labels and status text are enlarged. Stale readings retain readable contrast and are explicitly marked. On narrow screens, the pin strip scrolls horizontally instead of expanding into a tall grid.

Browser checks with mocked serial ports verified the exact firmware detection probe, automatic CPR while hidden, true-color rendering, direct arrow/Enter input, status-toolbar scroll-region preservation, redraw command, sticky geometry, and no document-width overflow on mobile. Physical-device terminal behavior remains to be confirmed on the Bus Pirate.


## Scope and logic analyzer

Both views use the **second CDC binary port**. Opening capture releases the pin monitor's connection first; an already selected port is reused. The monitor is disabled while capture owns the port. The terminal can remain connected. Leaving the capture views or switching between scope and logic closes the capture connection; capture data remains in memory. Firmware binmode selection is explicit: the app does not guess menu indices or save device preferences. The **Set binary interface…** action releases the binary connection before opening the terminal menu.

### Logic analyzer — SUMP

1. In Console run `binmode`, select **SUMP logic analyzer**, and finish the save question.
2. Open **Logic analyzer**, connect the binary port, and select the rate (Hz), sample depth, and trigger.
3. Click **Capture**. Immediate, rising, falling, high-level and low-level triggers are supported on one selected IO. All eight channels are acquired. Every returned sample is post-trigger; pre-trigger capture is not offered.
4. Use channel toggles, zoom, pan and two measurement cursors. Export CSV, VCD, or JSON with capture settings.

The client checks the `1ALS` identity and reads metadata for channel count, RAM and sampling-clock ceiling. Rates are configurable within the hardware limit and PIO divider range. The UI computes the expected actual rate using this firmware's 100 MHz SUMP command clock and RP2040 PIO divider quantization, including integer rounding at high speeds. It is an estimate based on firmware/metadata, not a measured frequency. Capture depths are 1,024–131,072 samples, capped by device memory. Eight-bit group 0 is enabled; other groups and RLE are disabled. Sample and delay counts are equal, avoiding unsupported pre-trigger history. Returned bytes are newest-first and reversed before plotting/export.

**Firmware side effect:** in the supplied firmware (`93f3b9c`), opening SUMP in HiZ or without a terminal connection enables a 3.3 V supply. The view displays this before connection. SUMP also allocates the shared logic buffer/PIO resources. Confirm target wiring and voltage reference. Cancel/timeouts close the binary port and drop DTR to let firmware release capture resources; merely sending SUMP reset does not fully stop the PIO in this revision.

### Scope — BPIO2 voltage snapshots

Select **BPIO2 flatbuffer interface** in `binmode`, open **Scope**, connect, then choose a polling rate of **1–50 samples/s** and duration of **1–600 seconds**. Record or stop on demand; the latest 10,000 snapshots are retained. The pin monitor receives the same status readings. Select IO0–IO7, volts/div, center voltage, zoom, pan and measurement cursors. Export timestamped CSV or JSON.

This is a low-bandwidth voltage scope/trend view. Each BPIO2 status request performs an ADC sweep and returns voltages. All eight pin voltages are retained, but they are sequential measurements, not simultaneous sampling. Requests never overlap, so the effective rate may be below the requested rate. Points use **host response-arrival timestamps** (including USB and browser latency), and the effective rate is displayed. The graph uses those irregular timestamps rather than inventing evenly spaced samples.

The board's native LCD oscilloscope can sample up to 500 ksample/s, but this firmware's BPIO2 schema has no command to read that sample buffer or set its ADC acquisition clock. The browser does not claim that polling provides native scope performance. A firmware extension would be needed for high-speed analog binary capture.

### Capture protocol sources and checks

Implementation was checked against the exact supplied firmware revision:

* [SUMP command handling](https://github.com/DangerousPrototypes/BusPirate5-firmware/blob/93f3b9c/src/binmode/sump.c)
* [SUMP constants](https://github.com/DangerousPrototypes/BusPirate5-firmware/blob/93f3b9c/src/binmode/sump.h)
* [Logic analyzer timing and dump order](https://github.com/DangerousPrototypes/BusPirate5-firmware/blob/93f3b9c/src/binmode/logicanalyzer.c)
* [BPIO2 interface](https://docs.buspirate.com/docs/binmode-reference/protocol-bpio2/)
* [Native scope documentation](https://docs.buspirate.com/docs/scope/)

Tests cover framing, clock quantization, counts/group flags, edge-trigger configuration, fragmented binary reads, cancellation/timeouts, SUMP metadata, chronological reversal and CSV/VCD export. Browser checks use mocked binary ports for rate changes, waveform drawing, scope recording, shared pin status, port release on navigation, and mobile layout. Physical captures still need verification on a known signal generator/target.
