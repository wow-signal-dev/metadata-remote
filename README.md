<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="static/mdrm-logo-dark-theme.png"><img src="static/mdrm-logo-light-theme.png" alt="Metadata Remote" width="600"></picture>
</p>

<p align="center">
  <a href="https://github.com/wow-signal-dev/metadata-remote/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/github/v/release/wow-signal-dev/metadata-remote?color=72d2c0"><img src="https://img.shields.io/github/v/release/wow-signal-dev/metadata-remote" alt="Latest release"></picture></a>&nbsp;&nbsp;&nbsp;
  <a href="https://github.com/wow-signal-dev/metadata-remote/pkgs/container/metadata-remote"><picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Fwow-signal-dev%2Fmetadata-remote%2Fmetadata-remote&query=downloadCount&label=downloads&logo=docker&logoColor=white&color=72d2c0"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Fwow-signal-dev%2Fmetadata-remote%2Fmetadata-remote&query=downloadCount&label=downloads&logo=docker&logoColor=white&color=blue" alt="Docker image downloads"></picture></a>&nbsp;&nbsp;&nbsp;
  <a href="https://github.com/wow-signal-dev/metadata-remote/stargazers"><picture><source media="(prefers-color-scheme: dark)" srcset="https://img.shields.io/github/stars/wow-signal-dev/metadata-remote?style=flat&color=72d2c0"><img src="https://img.shields.io/github/stars/wow-signal-dev/metadata-remote?style=flat&color=blue" alt="GitHub stars"></picture></a>
</p>

<div align="center">

Edit your server's music metadata from any browser.<br>
No database, no library managers, no SSH.

[Quick Start](#quick-start) • [Features](#features) • [Comparison](#comparison-with-other-tools) • [Documentation](#documentation) • [Configuration](#configuration) • [Contributing](#contributing)

</div>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/readme/desktop-dark.on-dark.webp"><img src="screenshots/readme/desktop-dark.on-light.webp" alt="Metadata Remote on desktop, dark mode" width="520"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/readme/mobile-dark.on-dark.webp"><img src="screenshots/readme/mobile-dark.on-light.webp" alt="Metadata Remote on mobile, dark mode" width="256"></picture>
</p>

<details>
<summary>Take a look at light mode</summary>
<br>

<p align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/readme/desktop-light.on-dark.webp"><img src="screenshots/readme/desktop-light.on-light.webp" alt="Metadata Remote on desktop, light mode" width="520"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="screenshots/readme/mobile-light.on-dark.webp"><img src="screenshots/readme/mobile-light.on-light.webp" alt="Metadata Remote on mobile, light mode" width="256"></picture>
</p>

</details>

## Why?

Need to edit audio metadata on a headless server? Until now you had to either use complex CLI tools over SSH, download files to edit locally, or navigate heavyweight library managers like Beets that require database backends, import pipelines, and complex configuration. Metadata Remote _"just does one thing well"_ — spin up a Docker container, open a browser on any device, and edit your metadata.

## Quick Start

```bash
# Download docker-compose.yml
wget https://raw.githubusercontent.com/wow-signal-dev/metadata-remote/main/docker-compose.yml

# Set your music directory
nano docker-compose.yml  # Change /PATH/TO/YOUR/FILES to your music folder

# Start the service
docker compose up -d    # docker-compose up -d on older installations
```

Then open `http://localhost:8338` (or the server's address) in a browser.

Without Compose:

```bash
docker run -d \
  --name metadata-remote \
  -p 8338:8338 \
  -v /your/music:/music \
  -e PUID=1000 \
  -e PGID=1000 \
  ghcr.io/wow-signal-dev/metadata-remote:latest
```

Images are available for x86_64, ARM64 and ARMv7. For the full Compose file, several music folders, Unraid and Synology, see [docs/installation.md](docs/installation.md).

## Features

- **Edit every text tag** - Standard and extended fields; add custom fields or delete existing ones; a larger editor opens for lyrics and other long text
- **Formats** - MP3, FLAC, OGG, OPUS, M4A, M4B, WMA, WAV and WavPack
- **Bulk editing** - Apply a change to one file, a selection of files or a whole folder
- **Several values per tag** - Two artists or three genres are stored as separate values; type them separated by `;`
- **Suggestions** - Fills empty fields from filenames, folder names and MusicBrainz, ranked by confidence, with special handling of classical music, compilations and live recordings
- **Album art** - Upload or fetch from a web address, preview, delete and apply to many files
- **Undo and redo** - Up to 1000 changes, including bulk changes and renames
- **File management** - Rename files and folders, search folders at any depth, list a folder together with its subfolders; changes made by other programs show up without a reload
- **Playback** - Play a file in the browser while you go on editing
- **Keyboard and touch** - Every feature works without a mouse; phones get a single-pane layout with touch controls
- **Lightweight** - About 83 MB image, no database, no external dependencies; light and dark themes; works behind a reverse proxy

## Comparison with Other Tools

| | Metadata Remote | Mp3tag, Picard | Beets |
|---|---|---|---|
| **Runs on a headless server** | ✅ | ❌ | ✅ |
| **Setup time** | ✅ Under a minute | — | ❌ 30+ minutes |
| **Edit without importing** | ✅ | — | ❌ |
| **Bulk edits** | ✅ Point and click | — | ⚠️ Command line |
| **Undo** | ✅ Full history | — | ❌ |
| **Suggestions** | ✅ Several sources | — | ⚠️ MusicBrainz only |

## Documentation

- [Usage guide](docs/usage.md) - navigation and keyboard shortcuts, phones, playback, selecting several files, suggestions, editing history, album art
- [Installation](docs/installation.md) - Docker Compose, Docker Run, Unraid, ports and volumes
- [Synology NAS installation](Synology%20NAS%20Installation.md)
- [Troubleshooting](docs/troubleshooting.md) - permissions, a container that does not start or shows "unhealthy", missing folders or files, limits on large selections, suggestions that do not appear

In the app, press **?** for help and the complete list of keyboard shortcuts.

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `PUID` | 1000 | User ID for file permissions |
| `PGID` | 1000 | Group ID for file permissions |
| `MUSIC_DIR` | /music | Internal container music path |
| `SHOW_HIDDEN_FILES` | false | Set to `true` to list audio files and folders whose names start with `.`, and Synology's `@eaDir` folders |

The web interface listens on port `8338`, and your music is mounted at `/music`; see [docs/installation.md](docs/installation.md#ports-and-volumes).

## Security

**⚠️ Important**: This application is designed for internal network use. Do not expose directly to the internet without proper authentication and encryption (reverse proxy with SSL recommended).

## Contributing

Contributions welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines.

### Development Setup
```bash
git clone https://github.com/wow-signal-dev/metadata-remote.git
cd metadata-remote
# See CONTRIBUTING.md for local development setup
```

## Author

Created and maintained by Dr. William Nelson Leonard ([@wow-signal-dev](https://github.com/wow-signal-dev)).

## Contributors

- [@gauravjot](https://github.com/gauravjot) - File filtering feature
- [@JanJoh](https://github.com/JanJoh) - "Performer" as its own field, separate from Artist
- [@tknoeny](https://github.com/tknoeny) - Album art from a URL
- [@sigizito](https://github.com/sigizito) - Unraid template

## License

AGPL-3.0 License - see [LICENSE](LICENSE) file for details.

## Acknowledgments

- [Mutagen](https://github.com/quodlibet/mutagen) - Python multimedia tagging library (LGPL-2.1+)
- [MusicBrainz](https://musicbrainz.org) for their amazing open music database
- All our users and contributors

---

**Built with ❤️ for the self-hosted media server community**
