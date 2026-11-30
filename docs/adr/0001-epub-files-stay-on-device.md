# EPUB files stay on the device; only metadata and annotations sync

Margin is local-first: each client imports, stores and renders EPUB files on the device, and Sync moves only Book metadata, Reading positions, Bookmarks, Highlights, Collections and settings. We chose this over syncing the files to cloud storage to keep book content private (NFR-13), avoid storage costs that would force a paid tier, and keep every feature but Sync working offline. The desktop drop-zone copy ("appear on your phone and tablet too") contradicted this and is changed; a Book synced from another Device without its file on this one has to be imported here before it can be read.

## Consequences

- A Book is matched across Devices by the hash of its file, so the same edition imported on two Devices is one Book.
- An optional cloud copy of the file stays a candidate for v1.1; the presigned-URL endpoints in the SRS are not built in v1.
