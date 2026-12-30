/* Sample data only: invented names and example.test addresses. */
(function () {
  "use strict";
  var W = window.WM = window.WM || {};

  var KB = 1024, MB = 1024 * KB, GB = 1024 * MB;
  W.units = { KB: KB, MB: MB, GB: GB };

  W.categories = [
    { id: "general", name: "General", kind: "other", ext: "", folder: "/downloads" },
    { id: "compressed", name: "Compressed", kind: "archive", ext: "zip 7z rar gz xz tar", folder: "/downloads/compressed" },
    { id: "documents", name: "Documents", kind: "document", ext: "pdf txt csv md epub", folder: "/downloads/documents" },
    { id: "music", name: "Music", kind: "music", ext: "mp3 flac ogg wav", folder: "/downloads/music" },
    { id: "programs", name: "Programs", kind: "program", ext: "exe msi deb rpm AppImage apk", folder: "/downloads/programs" },
    { id: "video", name: "Video", kind: "video", ext: "mp4 mkv webm", folder: "/downloads/video" }
  ];

  W.queues = [
    { id: "main", name: "Main download queue", running: true, concurrent: 4, start: "01:00", stop: "06:00", retry: "", once: "", days: [1, 1, 1, 1, 1, 1, 1], atStartup: false },
    { id: "sync", name: "Synchronization queue", running: false, concurrent: 2, start: "12:00", stop: "13:00", retry: "3", once: "", days: [0, 1, 1, 1, 1, 1, 0], atStartup: false },
    { id: "night", name: "Overnight", running: false, concurrent: 1, start: "23:30", stop: "07:00", retry: "", once: "", days: [1, 0, 0, 0, 0, 0, 1], atStartup: true }
  ];

  /* name, size in MB (0 = unknown), percent done, state, category, extra */
  var rows = [
    ["sample-linux-13.1-amd64.iso", 3819.52, 59.5, "downloading", "general", { url: "https://downloads.example.test/linux.iso", speed: 12.2, queue: "main" }],
    ["sample-open-data", 3819.52, 59.5, "downloading", "general", { torrent: true, folderItem: true, speed: 12.2, up: 0.42, url: "magnet:?xt=urn:btih:0123456789012345678901234567890123456789", peers: 18, seeds: 41 }],
    ["sample-conference-keynote-1080p.mp4", 1482, 23.1, "downloading", "video", { speed: 4.6, queue: "main" }],
    ["sample-project-assets.zip", 174.5, 0, "queued", "compressed", { queue: "main" }],
    ["sample-documentation.pdf", 4.1, 100, "finished", "documents"],
    ["sample-backup-of-the-whole-studio-workstation-including-settings-and-archived-projects-2026-12-31-final-version-2.tar.gz", 8420, 41.7, "stopped", "compressed", { queue: "night" }],
    ["sample-تقرير-البيانات-السنوي-للمشروع-المفتوح-2026.pdf", 18.4, 100, "finished", "documents"],
    ["sample-nightly-build.AppImage", 0, 0, "downloading", "programs", { speed: 1.8, received: 212.4 }],
    ["sample-recording.mp4", 84.9, 27, "stopped", "video"],
    ["sample-dataset-mirror.tar.xz", 2210, 12.4, "error", "compressed", { error: "The link expired: the server answered 403 Forbidden. Get a fresh address and use Replace link.", short: "Link expired" }],
    ["sample-album-field-recordings.flac", 612, 100, "finished", "music"],
    ["sample-wallpaper-pack-4k.7z", 340, 87.2, "downloading", "compressed", { speed: 2.3, queue: "main" }],
    ["sample-creative-commons-films", 6920, 100, "finished", "video", { torrent: true, folderItem: true, seeding: true, up: 1.14, peers: 7, seeds: 112 }],
    ["sample-toolchain-setup.exe", 246, 100, "finished", "programs"],
    ["sample-map-tiles-region-north.pmtiles", 5310, 3.2, "queued", "general", { queue: "sync" }],
    ["sample-photo-scan-0001.tiff", 96, 100, "finished", "general"],
    ["sample-release-notes.txt", 0.02, 100, "finished", "documents"],
    ["sample-virtual-machine.qcow2", 11240, 64.8, "stopped", "general"],
    ["sample-podcast-episode-114.mp3", 58, 100, "finished", "music"],
    ["sample-server-image.img", 1960, 0, "queued", "general", { queue: "main" }],
    ["sample-camera-footage-day-2.mkv", 4096, 9.8, "error", "video", { error: "Not enough free space in /downloads/video.", short: "Disk full" }],
    ["sample-fonts-collection.zip", 41.3, 100, "finished", "compressed"],
    ["sample-encyclopedia-offline.zim", 9480, 71.3, "stopped", "documents", { torrent: true, peers: 0, seeds: 0 }],
    ["sample-mobile-app.apk", 67.8, 100, "finished", "programs"],
    ["sample-live-stream-capture.webm", 0, 0, "stopped", "video", { received: 734 }],
    ["sample-research-paper-preprint.pdf", 2.3, 100, "finished", "documents"],
    ["sample-game-demo-linux.tar.gz", 1840, 48, "queued", "compressed", { queue: "night" }],
    ["sample-drone-panorama.jpg", 22.7, 100, "finished", "general"],
    ["sample-lecture-series-week-03.mp4", 512, 100, "finished", "video"],
    ["sample-firmware-4.2.bin", 16, 100, "finished", "general"],
    ["sample-translation-memory.tmx", 7.9, 0, "queued", "documents", { queue: "sync" }],
    ["sample-sound-effects-library.zip", 2380, 34.6, "stopped", "compressed"],
    ["sample-desktop-environment.deb", 128, 100, "finished", "programs"],
    ["sample-weather-archive-2025.csv", 884, 100, "finished", "documents"],
    ["sample-install-media-arm64.iso", 2980, 0, "queued", "general", { queue: "night" }],
    ["sample-interview-raw-audio.wav", 1210, 77.5, "stopped", "music"],
    ["sample-design-system-export.fig.zip", 88, 100, "finished", "compressed"],
    ["sample-satellite-image-tile.tif", 430, 5.1, "error", "general", { error: "The server closed the connection and does not support resuming.", short: "Connection lost" }],
    ["sample-ebook-bundle.epub", 36, 100, "finished", "documents"],
    ["sample-3d-model-pack.7z", 760, 100, "finished", "compressed"],
    ["sample-database-dump.sql.gz", 1340, 100, "finished", "compressed"],
    ["sample-music-video-final-cut.mp4", 298, 0, "queued", "video", { queue: "main" }],
    ["sample-kernel-sources.tar.xz", 142, 100, "finished", "compressed"],
    ["sample-training-slides.pdf", 12.6, 100, "finished", "documents"],
    ["sample-remix-stems.zip", 505, 62, "stopped", "music"],
    ["sample-portable-editor.msi", 94, 100, "finished", "programs"],
    ["sample-timelapse-city.mkv", 2210, 100, "finished", "video"],
    ["sample-checksums.sha256", 0.01, 100, "finished", "general"]
  ];

  W.items = rows.map(function (r, i) {
    var x = r[5] || {};
    var size = r[1] * MB;
    var done = size ? size * r[2] / 100 : (x.received || 0) * MB;
    var added = new Date(2026, 11, 30, 14, 10);
    added.setMinutes(added.getMinutes() - i * i * 9 - i * 17);
    var cat = r[4];
    return {
      id: "d" + (i + 1),
      name: r[0],
      size: size,
      done: done,
      state: r[3],
      category: cat,
      url: x.url || "https://" + (i % 3 === 0 ? "files" : i % 3 === 1 ? "mirror" : "downloads") + ".example.test/" + encodeURIComponent(r[0]),
      speed: (x.speed || 0) * MB,
      baseSpeed: (x.speed || 2.4) * MB,
      up: (x.up || 0) * MB,
      queue: x.queue || "",
      torrent: !!x.torrent,
      folderItem: !!x.folderItem,
      seeding: !!x.seeding,
      peers: x.peers || 0,
      seeds: x.seeds || 0,
      ratio: x.torrent ? (x.seeding ? 1.84 : 0.12) : null,
      error: x.error || "",
      short: x.short || "",
      added: added.getTime(),
      description: i % 7 === 0 ? "Sample entry " + (i + 1) : "",
      folder: W.categories.filter(function (c) { return c.id === cat; })[0].folder,
      resume: !(x.short === "Connection lost"),
      connections: 6
    };
  });

  W.feeds = [
    { id: "f1", title: "Sample project releases", url: "https://releases.example.test/feed.xml", every: "Every hour", checked: "14:05",
      rules: "linux amd64", entries: [
        ["sample-linux-13.1-amd64.iso", "Today 09:12", "Downloaded"],
        ["sample-linux-13.1-arm64.iso", "Today 09:12", "No match"],
        ["sample-linux-13.0-amd64.iso", "Dec 18", "Downloaded"],
        ["sample-linux-13.0-netinst-amd64.iso", "Dec 18", "Skipped: already there"]
      ] },
    { id: "f2", title: "Sample weekly podcast", url: "https://audio.example.test/podcast/feed", every: "Every 6 hours", checked: "11:40",
      rules: "", entries: [
        ["sample-podcast-episode-115.mp3", "Dec 29", "New"],
        ["sample-podcast-episode-114.mp3", "Dec 22", "Downloaded"],
        ["sample-podcast-episode-113.mp3", "Dec 15", "Downloaded"]
      ] },
    { id: "f3", title: "Sample open data drops", url: "https://data.example.test/rss", every: "Every day", checked: "Yesterday",
      rules: "csv", entries: [
        ["sample-weather-archive-2025.csv", "Dec 01", "Downloaded"],
        ["sample-traffic-counts-2025.parquet", "Nov 14", "No match"]
      ] }
  ];
})();
