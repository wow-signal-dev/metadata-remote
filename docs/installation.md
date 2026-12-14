# Installation

Metadata Remote runs as a Docker container. See also the [README](../README.md), the [Usage Guide](usage.md) and [Troubleshooting](troubleshooting.md).

## Docker Compose (Recommended)

```yaml
version: '3.8'
services:
  metadata-remote:
    image: ghcr.io/wow-signal-dev/metadata-remote:latest
    container_name: metadata-remote
    ports:
      - "8338:8338"
    volumes:
      - /your/music/directory:/music
      # To add multiple music folders, mount them as well like this:
      # - /path/to/music1:/music/Library1
      # - /path/to/music2:/music/Library2
      # ... etc.
    environment:
      - PUID=1000
      - PGID=1000
      # Uncomment the line below to show hidden files and folders (names starting with . and Synology's @eaDir)
      # - SHOW_HIDDEN_FILES=true
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "wget", "--no-verbose", "--tries=1", "--spider", "http://127.0.0.1:8338/health"]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 40s
```

## Running the Container

```bash
# For newer Docker installations (Compose V2):
docker compose up -d

# For older installations (Compose V1):
docker-compose up -d
```

Then open `http://localhost:8338` (or the server's address) in a browser.

## Docker Run

```bash
docker run -d \
  --name metadata-remote \
  -p 8338:8338 \
  -v /your/music:/music \
  -e PUID=1000 \
  -e PGID=1000 \
  ghcr.io/wow-signal-dev/metadata-remote:latest
```

## Unraid

Metadata Remote is not in Community Apps yet, but the repository has a template, [`unraid/my-metadata-remote.xml`](../unraid/my-metadata-remote.xml), that you can install by hand:

1. Open a terminal on the Unraid server and download the template into the folder for user templates:

   ```bash
   wget -O /boot/config/plugins/dockerMan/templates-user/my-metadata-remote.xml \
     https://raw.githubusercontent.com/wow-signal-dev/metadata-remote/main/unraid/my-metadata-remote.xml
   ```

2. In the Unraid web interface go to **Docker** → **Add Container** and choose **metadata-remote** from the **Template** list.
3. Set **Library** to your music folder (for example `/mnt/user/music`) and press **Apply**.

The template sets `PUID=99` and `PGID=100` (`nobody:users`), the owner Unraid uses for files on its shares.

## Synology

See [Synology NAS Installation](../Synology%20NAS%20Installation.md).

## Ports and Volumes

- `8338` - Web interface (configurable in docker-compose.yml)

- `/music` - Mount your music directory here (read/write access required)

Audio files directly in the mounted directory are shown under **Top-level files** in the Folders pane; sub-folders appear below it.

Only what is mounted under `/music` is accessible. A symbolic link inside the library that points to a location outside the mounted directories is not listed or opened; mount that location as an additional volume under `/music` instead (see the Docker Compose example above).

The environment variables are listed in the [README](../README.md#configuration).
