# tabs-to-watchlater

Firefox extension that saves YouTube videos from your open tabs (including
unloaded/discarded Sidebery tabs) or from exported Sidebery JSON snapshots into
YouTube Watch Later.

## Install (temporary)
1. Open `about:debugging#/runtime/this-firefox`
2. **Load Temporary Add-on…** and pick `manifest.json`
3. Log in to YouTube, then use the toolbar icon.

## Use
- **Scan open tabs** or **Import Sidebery JSON…** (multiple files allowed)
- **Add to Watch Later** — duplicates are removed, already-added videos are
  skipped (tracked in `storage.local`), failures stay queued for retry.

## Caveat
The official YouTube API cannot write to Watch Later. This calls the unofficial
InnerTube `edit_playlist` endpoint with your logged-in session, so it may break
if YouTube changes it.
