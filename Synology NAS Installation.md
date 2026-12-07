## Synology NAS Users

### From Version 1.3.1: No Special Setup Needed

Metadata Remote 1.3.1 and later work on a Synology NAS with the standard volume configuration:

```yaml
volumes:
  - /volume1/music:/music
```

Two things that used to cause trouble on Synology are handled by the app itself:

- **`@eaDir` folders are hidden.** DSM creates an `@eaDir` folder inside every folder it indexes, holding thumbnails and index data (including sub-folders named like your audio files, such as `Song.mp3`). They contain no music and no longer appear in the folder tree or in folder search results.
- **Audio files at the top level of the mounted folder are shown.** They are listed under **Top-level files** at the top of the Folders pane. Earlier versions could not show them, so a folder mounted directly as `/music` with files at its top level appeared to contain "No audio files".

To see `@eaDir` folders anyway, set `SHOW_HIDDEN_FILES=true` (this also shows files and folders whose names start with `.`).

### Set PUID and PGID

Use the user and group ID of the DSM account that owns your music, so saved files keep the right owner. On most Synology systems the first user is `1026` and the `users` group is `100`:

```yaml
environment:
  - PUID=1026
  - PGID=100
```

To check your own values, connect by SSH and run `id your-username`.

### Already Using the `/music/music` Mount?

Earlier versions of this guide recommended a nested mount as a workaround:

```yaml
volumes:
  - /path/to/your/music:/music/music:rw
```

This keeps working in 1.3.1 and you do not have to change it. Your library simply appears one level down, inside a folder named `music`. If you prefer the simpler layout, change the mount to `/path/to/your/music:/music` and recreate the container.

Why the workaround helped: it placed your files one level below the top of the library, where older versions could list them. It did not hide `@eaDir` folders, which is why they stayed visible for some users in versions before 1.3.1.

### Versions Before 1.3.1

If you cannot update yet:

- Use the nested mount shown above, or keep your music in sub-folders rather than at the top level of the mounted folder.
- `@eaDir` folders will be listed. They are harmless and can be ignored.

### Complete Setup Guide

For a step-by-step installation guide written for Synology NAS users (Portainer, folder creation, PUID/PGID), see the tutorial by [@mariushosting](https://github.com/mariushosting):

📖 **[How to Install Metadata Remote on Your Synology NAS](https://mariushosting.com/how-to-install-metadata-remote-on-your-synology-nas/)**

The tutorial uses the nested mount, which works with every version.

*Special thanks to [@mariushosting](https://github.com/mariushosting) for finding the original workaround and for the detailed documentation that has helped the Synology community.*
