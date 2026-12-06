# Folder Branch Graph for Obsidian

<p align="left">
  <a href="https://github.com/yasemineren/folder-branch-graph/releases">
    <img src="https://img.shields.io/github/v/release/yasemineren/folder-branch-graph?style=for-the-badge&logo=obsidian&logoColor=white&color=7f6df2&labelColor=1e1e1e" alt="Version" />
  </a>
  <a href="https://github.com/yasemineren/folder-branch-graph/releases">
    <img src="https://img.shields.io/github/downloads/yasemineren/folder-branch-graph/total?style=for-the-badge&logo=github&logoColor=white&color=44cf6e&labelColor=1e1e1e" alt="Downloads" />
  </a>
  <a href="https://github.com/yasemineren/folder-branch-graph/stargazers">
    <img src="https://img.shields.io/github/stars/yasemineren/folder-branch-graph?style=for-the-badge&logo=github&logoColor=white&color=a855f7&labelColor=1e1e1e" alt="Stars" />
  </a>
  <a href="https://github.com/yasemineren/folder-branch-graph/blob/main/LICENSE">
    <img src="https://img.shields.io/github/license/yasemineren/folder-branch-graph?style=for-the-badge&color=3b82f6&labelColor=1e1e1e" alt="License" />
  </a>
</p>

A **folder-first, interactive graph view** for Obsidian built with D3 force physics. Start with a clean overview of your folders, then click any folder to dynamically branch out its notes, `#tags`, attachments, and `[[wikilinks]]`.

<!-- BURAYA_DEMO_VIDEO_VEYA_GIF_LINKI_GELECEK -->

## Why Folder Branch Graph?

Obsidian's native Graph View treats notes as the primary nodes and hides folder structure. **Folder Branch Graph** keeps the native "Second Brain" look and organic physics while putting your **folder hierarchy** at the center:

* **Folder-First Navigation:** Starts clean with only folders visible. Click a folder node to expand or collapse its contents on demand.
* **Native-Style Physics:** Smooth, elastic D3 force simulation with real-time sliders for Center Force, Repel Force, Link Force, and Link Distance.
* **Full Control Panel:** Collapsible Filters, Color Groups (`path:` and `#tag` queries), Display settings (arrows, node size, line thickness, text fade, timelapse animation), and Forces.
* **RGB Color Palette:** Customize colors for folders, expanded folders, notes, tags, attachments, and links directly from an RGB color picker.
* **Live Vault Sync:** Automatically updates the graph in real time whenever you create, rename, or delete folders, notes, or tags.

## Installation (via BRAT)

1. Install the **BRAT** plugin from Obsidian's Community Plugins store and enable it.
2. Open **Settings → BRAT → Add Beta plugin**.
3. Paste this repository URL:
   ```text
   [https://github.com/yasemineren/folder-branch-graph](https://github.com/yasemineren/folder-branch-graph)
