![Tab Overview](docs/cover.png)

# Tab Overview

A Chrome extension that shows all your open tabs as a grid of thumbnails, like Safari's Tab Overview.

- Open or close it with the toolbar icon or `Cmd+Shift+E` (change it at `chrome://extensions/shortcuts`).
- Click a tab to switch to it, or use the arrow keys and `Enter`. `Esc` goes back.
- Start typing to search titles and URLs. Hover a tab to close it.
- Tab groups keep their name, color and order. Search matches group names too. The Groups switch turns the grouping off and on.
- Tabs are grouped by window when more than one is open.

## Install

`chrome://extensions` → turn on Developer mode → Load unpacked → select this folder.

Keep Developer mode on, otherwise Chrome disables the extension. After that it updates itself: when the version in `manifest.json` changes on disk, the extension reloads within about a minute of use.

## Thumbnails

Chrome only lets an extension capture the tab you are looking at, so a thumbnail appears after you first visit a tab. Until then the card shows the site icon. Chrome's own pages never get a thumbnail.

Thumbnails stay in the local browser storage, are never sent anywhere, and are deleted when the page is closed. Incognito tabs are never captured.
