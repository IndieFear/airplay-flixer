<p align="center"><img src="extension/icons/app.svg" width="96" alt="Airplay Flixer icon"></p>

# Airplay Flixer

Cast web videos from Chrome to Apple TV or a compatible DLNA receiver using a macOS menu bar companion.

[Download the latest release](https://github.com/IndieFear/airplay-flixer/releases/latest) · [Report an issue](https://github.com/IndieFear/airplay-flixer/issues)

## Features

| Category | What you can do |
| --- | --- |
| **Casting** | Detect video streams, choose the quality and cast to an AirPlay or DLNA device on your network. Click the video cast icon to start immediately, or use its arrow to choose a device, subtitle track and quality. Fixed resolutions are available for HLS variants with confirmed integrated audio. If detection is uncertain, play a few seconds and retry or choose manually on the video. Shift-click for advanced options. |
| **Playback** | Play, pause, seek and stop from Chrome when the receiver supports those controls. See the available resolution and bitrate. The browser video pauses when the TV confirms playback. |
| **Subtitles** | Choose a track for one cast or set a default language. Find tracks on OpenSubtitles or SubDL, adjust the timing, or use local auto-sync on AirPlay. On DLNA, try a separate SRT with automatic burn-in as a fallback. |
| **Downloads** | Save a video to your Mac with the selected external subtitle track as a matching SRT file. |

## Install

1. Extract the release ZIP, move **Airplay Flixer.app** to **Applications** and open it. Allow local network access if prompted.
2. In `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the **Chrome Extension** folder from the ZIP.
3. In **Playback**, choose a device. Pair your Apple TV if prompted, then play a video in Chrome and click the cast icon over the video. If a cast is already active, the icon opens the controls.

The prebuilt app targets **Apple Silicon with macOS 26 or later**. The Mac and TV must be on the same network. Install FFmpeg with `brew install ffmpeg` for HLS downloads, subtitle synchronization and DLNA burn-in. macOS may ask for approval on first launch. [Apple installation guidance](https://support.apple.com/en-us/102445)

## Build from source

Requires macOS, Python 3.12+, Xcode Command Line Tools and Node.js.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements-lock.txt
.venv/bin/python scripts/build.py
```

The app, unpacked extension and ZIPs are generated in `dist/`. Run `npm test` and `.venv/bin/python -m unittest discover -s tests` to check the source.

## Local playback test with VLC on macOS

With the development environment installed, run `.venv/bin/python scripts/vlc_test.py --demo` for a short HLS playback, pause and stop check using FFmpeg and VLC in Applications.

VLC Test has its own subtitle catalog settings under Settings. Configure a provider there to search directly from the video menu.

For a real browser video, open **Test VLC.command**, keep Terminal open and load **dist/VLC Test** as an unpacked Chrome extension. Temporarily disable the regular extension to avoid overlapping buttons. Refresh the video tab, then click the cast icon. The local receiver uses the project's media relay on loopback and launches a separate VLC process. This tests stream selection and playback. AirPlay pairing and receiver compatibility still require an actual receiver.

Stop with Ctrl+C and disable the test extension. The test copy uses a new local port and token on each launch, so reload it in Chrome after restarting the script.
