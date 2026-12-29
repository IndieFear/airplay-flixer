<p align="center">
  <img src="extension/icons/app.svg" width="100" alt="Airplay Flixer icon">
</p>

<h1 align="center">Airplay Flixer</h1>
<p align="center"><strong>Cast web videos from Chrome to your TV in one click.</strong></p>
<p align="center">A native macOS companion and Chrome extension for AirPlay and DLNA, with subtitles, playback controls and downloads.</p>

<p align="center">
  <a href="https://github.com/IndieFear/airplay-flixer/releases/latest"><strong>Download for Mac</strong></a> ·
  <a href="#install">Installation</a> ·
  <a href="https://github.com/IndieFear/airplay-flixer/issues">Report an issue</a>
</p>

<p align="center">
  <img src="docs/screenshots/one-click-cast.png" width="920" alt="Airplay Flixer in-player cast button, confirmation and playback controls in Chrome">
</p>
<p align="center"><em>Cast from the video itself and control playback without leaving your browser.</em></p>

## What you can do

| | Feature | |
| :---: | :--- | :--- |
| 📺 | **One-click casting** | Cast directly from a video to your saved Apple TV or compatible DLNA receiver. |
| 🎛️ | **Playback controls** | Play, pause, skip, seek and stop when supported by the receiver. View resolution and bitrate. |
| 🎞️ | **Video sources & quality** | Detect available streams and select automatic or fixed HLS quality when integrated audio is confirmed. |
| 💬 | **Subtitles** | Use embedded or external tracks, search OpenSubtitles and SubDL, adjust timing, and use local auto-sync on AirPlay. DLNA can use separate SRT or burn-in. |
| ⬇️ | **Downloads** | Save compatible videos and their selected external subtitle track to your Mac. |
| 🔄 | **Automatic updates** | The Mac companion checks for signed updates with Sparkle; from v0.23.0, the managed Chrome extension updates alongside it. |
| 🌗 | **Light & dark mode** | Use your system appearance or choose a theme for the popup and in-player controls. |

## See it in action

<p align="center">
  <img src="docs/screenshots/playback.png" width="920" alt="Airplay Flixer ready to cast, now playing and settings screens in light and dark modes">
</p>
<p align="center"><em>Ready to cast · Now playing · Settings</em></p>

<sub>UI screenshots from the v0.21 development preview using demo data. The current release adds automatic Mac and managed Chrome extension updates.</sub>

## Website compatibility

Airplay Flixer is designed to work across streaming websites, not just a predefined list of services. Its Chrome extension detects compatible web video sources and streams them to your TV.

Looking for websites to explore? See the community-maintained [FMHY video directory](https://fmhy.net/video).

> Compatibility depends on the video format, the site and the receiver. DRM-protected streams, unsupported formats and some embedded players may not work. Use Airplay Flixer only with content you are authorized to access, cast or download. The external directory is not an affiliation or a compatibility guarantee.

## How it works

```mermaid
flowchart LR
    A["Streaming website<br/>Video in Chrome"] --> B["Chrome extension<br/>Detect video & subtitles"]
    B <-->|Native messaging| C["macOS companion<br/>Manage playback & relay"]
    C -->|AirPlay| D["Apple TV"]
    C -->|DLNA| E["Compatible smart TV"]
    C -->|Optional| F["Local video download"]
```

The Chrome extension detects a playable source and sends it to the companion running on your Mac. The companion manages the connection, playback and subtitle handling. The Mac and your receiver must be on the same local network.

```mermaid
sequenceDiagram
    actor User
    participant Chrome
    participant Mac as Mac companion
    participant TV as Apple TV / DLNA
    User->>Chrome: Play a video and click Cast
    Chrome->>Mac: Send source, quality and subtitles
    Mac->>TV: Start playback
    TV-->>Mac: Confirm playback
    Mac-->>Chrome: Report status
    Chrome-->>User: Show playback controls
```

If detection is uncertain, play the video for a few seconds and retry, or select a source manually. Use the arrow beside the cast button for destination, subtitle and quality settings; Shift-click opens advanced options.

## Install

1. Extract the **Mac-arm64.zip** release archive, move **Airplay Flixer.app** to **Applications** and open it. Allow local network access if prompted.
2. Choose **Install Chrome extension…** in the Mac menu bar. In `chrome://extensions`, enable **Developer mode**, choose **Load unpacked** and select the **Chrome Extension** folder revealed in Finder. Leave Developer mode on.
3. In **Playback**, choose a device. Pair your Apple TV if prompted, then play a video in Chrome and click the cast icon over the video. If a cast is already active, the icon opens the controls.

The prebuilt app targets **Apple Silicon with macOS 26 or later**. The Mac and TV must be on the same network. Install FFmpeg with `brew install ffmpeg` for HLS downloads, subtitle synchronization and DLNA burn-in. macOS may ask for approval on first launch. [Apple installation guidance](https://support.apple.com/en-us/102445)

## Updates

If using v0.21.0 or earlier, install the latest Mac app manually once. The Mac app then checks GitHub daily while running. By default Sparkle downloads signed updates and prepares them for installation when you quit. Use **Updates** in the menu bar to check now or change these settings. A requested restart waits for casting, pairing, video downloads and subtitle analysis to finish. The app is locally signed and has no Apple notarization.

**One-time Chrome migration for existing users** — After opening v0.23.0 or later, repeat step 2 above without uninstalling the old extension. Use `~/Library/Application Support/Airplay Flixer/Chrome Extension` (press ⌘⇧G in the folder picker). Keeping the same extension ID preserves local preferences. Refresh open video tabs.

On launch the Mac app copies newer bundled versions into this folder. Chrome checks local files about once a minute, then reloads when the companion is reachable, playback and other tasks are idle and the popup is closed. No extension files are downloaded by Chrome. If Chrome is asleep, checks may be delayed. Confirm the automatic update message in **Settings → Updates**. The separate Chrome ZIP and the copy in the download folder are for manual updates only.

## Build from source

Requires macOS, Python 3.12+, Xcode Command Line Tools and Node.js.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements-lock.txt
.venv/bin/python scripts/build.py
```

The app, unpacked extension and ZIPs are generated in `dist/`. Run `npm test` and `.venv/bin/python -m unittest discover -s tests` to check the source.

The first build downloads Sparkle and verifies the pinned SHA-256. For offline builds set `SPARKLE_ARCHIVE` to the matching tar.xz file. The default feed targets official Apple Silicon builds. Forks should replace the feed URL, identifier and public key before distributing.

### Publishing stable updates

Build from a clean checkout of the merged commit on Apple Silicon. Increase the version in `extension/manifest.json` for every release. Keep a secure backup of the Sparkle signing key for `com.airplay-flixer.app` in the release Mac's Keychain. Losing it can force a manual reinstall. Never upload the private key.

```sh
.venv/bin/python scripts/build.py
.venv/bin/python tests/smoke_bundle.py
.venv/bin/python scripts/sign_release.py
.venv/bin/python tests/smoke_updates.py
version=$(node -p "require('./extension/manifest.json').version")
gh release create "v$version" --target "$(git rev-parse HEAD)" --draft --generate-notes \
  "dist/Airplay-Flixer-$version-Mac-arm64.zip" dist/Airplay-Flixer-Chrome.zip \
  "dist/Airplay-Flixer-$version-update.zip" dist/appcast.xml
```

Check all four assets before publishing the draft as the latest stable release. The signed feed at `releases/latest/download/appcast.xml` references the exact versioned update ZIP. Never edit it after signing or publish a latest release missing either file.

## Local playback test with VLC on macOS

With the development environment installed, run `.venv/bin/python scripts/vlc_test.py --demo` for a short HLS playback, pause and stop check using FFmpeg and VLC in Applications.

VLC Test has its own subtitle catalog settings under Settings. Configure a provider there to search directly from the video menu.

For a real browser video, open **Test VLC.command**, keep Terminal open and load **dist/VLC Test** as an unpacked Chrome extension. Temporarily disable the regular extension to avoid overlapping buttons. Refresh the video tab, then click the cast icon. The local receiver uses the project's media relay on loopback and launches a separate VLC process. This tests stream selection and playback. AirPlay pairing and receiver compatibility still require an actual receiver.

Stop with Ctrl+C and disable the test extension. The test copy uses a new local port and token on each launch, so reload it in Chrome after restarting the script.
