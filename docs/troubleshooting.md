# Troubleshooting

Solutions to common problems with Metadata Remote. See also [Installation](installation.md), the [Usage Guide](usage.md) and the [README](../README.md).

## Permission Issues
Ensure PUID/PGID match your user:
```bash
id -u  # Your user ID
id -g  # Your group ID
```

## Can't Access the Interface
```bash
docker ps               # Check if container is running
docker compose logs     # View logs for errors
docker-compose logs     # View logs for errors (for older Docker installations)
```

## Folders Missing After Updating to 1.3.0
Two defaults changed in 1.3.0:
- Folders whose names start with `.` are hidden unless `SHOW_HIDDEN_FILES=true` is set (previously the setting applied to files only).
- Symbolic links that lead outside the mounted music directory are no longer followed. Mount the target location as an additional volume under `/music`.

## Files at the Top Level of the Library Not Shown
Versions before 1.3.1 could not list audio files placed directly in the mounted music directory, only files inside folders. Update to 1.3.1 or later; the files then appear under **Top-level files** at the top of the Folders pane.

## Synology `@eaDir` Folders
Synology DSM creates an `@eaDir` folder inside each indexed folder. From 1.3.1 these are hidden; set `SHOW_HIDDEN_FILES=true` to list them. No special volume layout is needed any more, see [Synology NAS Installation](../Synology%20NAS%20Installation.md).

## Container Shows "unhealthy"
The health check requests `http://127.0.0.1:8338/health` from inside the container. Compose files from before December 2026 used `localhost`, which resolves to IPv6 inside the container while the server listens on IPv4 only, so a working container was reported as unhealthy. Update the `healthcheck` URL in your `docker-compose.yml` to `127.0.0.1` and recreate the container.

## "Addresses on the local network are not allowed"
Album art "From URL" is fetched by the server, not by your browser, and only from public addresses. An image on your own network (a NAS share, another container, `localhost`) is refused by design, and there is no setting to allow it. Download the image and use "Upload". The container also needs internet access for this feature.

## "At most 1,000 files can be changed at once" / Album Art Limit of 2 GB
These limits keep one request within the server's two-minute time limit; see the table under [Selecting Several Files](usage.md#selecting-several-files). Select fewer files, or work through a large folder in parts.

## Inference Not Working
- Suggestions appear only when you click an empty Title, Artist, Album, Album Artist, Year, Genre, Track #, Disc # or Composer field in the metadata pane, not in the "Add new metadata field" form (see [Smart Metadata Inference](usage.md#smart-metadata-inference))
- "No suggestions available" means that neither the file's name and folder nor MusicBrainz gave a result. Genre suggestions come from MusicBrainz only, from the tags of the file's artist or album artist, so there are none for an artist that MusicBrainz has no tags for
- "MusicBrainz is busy. Try again in a moment." means that MusicBrainz did not answer, even after three attempts. This happens when its servers are overloaded; click the empty field again a little later to repeat the request. If the filename and folders gave suggestions, those are shown instead of this message
- Ensure the container has internet connectivity for MusicBrainz queries (without it you get the same "MusicBrainz is busy" message)
- Check browser console for errors, and try refreshing the page

## History Not Saving
- History is stored in memory and clears on container restart
- This is by design for privacy and performance
- Future versions may add persistent storage options

## Container Not Starting
```bash
# Check container logs
docker compose logs metadata-remote    # (or docker-compose logs for older installations)

# Verify volume mounts
docker inspect metadata-remote
```

## Network Access Issues
```bash
# Verify container is running
docker ps

# Check port binding
netstat -tulpn | grep 8338
```
