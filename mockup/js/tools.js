/* Tools views: Feeds, Link grabber, Statistics, Server files. Simple but believable. */
(function () {
  "use strict";
  var W = window.WM, el = W.el, st = W.state, MB = W.units.MB, GB = W.units.GB;

  W.toolList = [
    { id: "feeds", name: "Feeds", icon: "feed" },
    { id: "grabber", name: "Link grabber", icon: "link" },
    { id: "stats", name: "Statistics", icon: "statistics" },
    { id: "files", name: "Server files", icon: "folder" }
  ];
  var feed = 0, grabAddress = "https://downloads.example.test/releases/", path = [];

  function head(title, extra) {
    return el("div", { class: "view-head" },
      el("button", { type: "button", class: "tb-btn icon-only drawer-btn", "aria-label": "Views", title: "Views", onclick: function () { W.openDrawer(); } }, W.icon("menu")),
      el("h1", { text: title }), el("span", { class: "grow" }), extra || null);
  }
  function tableOf(heads, rows, label) {
    return el("div", { class: "tool-card" }, el("table", { class: "dtable", "aria-label": label },
      el("thead", null, el("tr", null, heads.map(function (h) { return el("th", { scope: "col", class: h.cls || null, text: h.t }); }))),
      el("tbody", null, rows)));
  }

  /* ---------- feeds ---------- */
  function feeds(view) {
    view.appendChild(head("Feeds", el("button", { type: "button", class: "btn btn-small", onclick: function () { W.openAdd("https://releases.example.test/feed.xml"); } }, W.icon("add", "ic-16"), el("span", { text: "Add feed" }))));
    var list = el("div", { class: "feed-list", role: "group", "aria-label": "Feeds" });
    var detail = el("div", { class: "feed-detail" });
    function paintDetail() {
      var f = W.feeds[feed];
      W.clear(detail);
      var rule = el("input", { type: "text", id: "feed-rule", value: f.rules, placeholder: "Words that must be in the name" });
      var preview = el("tbody");
      var note = el("p", { class: "muted", role: "status" });
      function match() {
        f.rules = rule.value;
        var words = rule.value.toLowerCase().split(/\s+/).filter(Boolean);
        W.clear(preview);
        var n = 0;
        f.entries.forEach(function (e) {
          var ok = words.every(function (w) { return e[0].toLowerCase().indexOf(w) >= 0; });
          if (ok) n++;
          preview.appendChild(el("tr", null, el("td", { text: e[0], title: e[0] }), el("td", { class: "num", text: e[1] }),
            el("td", { class: "num" }, el("span", { class: ok ? "st-finished" : "muted", text: ok ? "Matches" : "No match" }))));
        });
        note.textContent = n + " of " + f.entries.length + " recent entries match" + (words.length ? "." : " (no rule: everything).");
      }
      rule.addEventListener("input", match);
      detail.appendChild(el("div", null, el("h2", { style: "font-size:16px;line-height:22px", text: f.title }),
        el("p", { class: "muted", style: "overflow-wrap:anywhere", text: f.url + " · " + f.every + " · checked " + f.checked })));
      detail.appendChild(el("div", { class: "rule-row" },
        el("button", { type: "button", class: "btn btn-small", onclick: function () { W.toast("Checked: nothing new"); } }, W.icon("refresh", "ic-16"), el("span", { text: "Check now" })),
        el("button", { type: "button", class: "btn btn-small", text: "Edit", onclick: W.notBuilt }),
        el("button", { type: "button", class: "btn btn-small btn-danger", text: "Stop following", onclick: W.notBuilt })));
      detail.appendChild(el("div", { class: "field" }, el("label", { for: "feed-rule", text: "Download rule" }), rule, note));
      detail.appendChild(el("div", null, el("h3", { text: "Match preview" }), el("div", { class: "tool-card" }, el("table", { class: "dtable" },
        el("thead", null, el("tr", null, el("th", { text: "Entry" }), el("th", { class: "num", text: "Published" }), el("th", { class: "num", text: "Rule" }))), preview))));
      detail.appendChild(el("div", null, el("h3", { text: "History" }), tableOf([{ t: "Entry" }, { t: "Published", cls: "num opt" }, { t: "Result" }],
        f.entries.map(function (e) { return el("tr", null, el("td", { text: e[0], title: e[0] }), el("td", { class: "num opt", text: e[1] }), el("td", { text: e[2] })); }), "History")));
      match();
    }
    W.feeds.forEach(function (f, i) {
      list.appendChild(el("button", { type: "button", "aria-current": String(i === feed), onclick: function () {
        feed = i;
        W.$$("button", list).forEach(function (b, n) { b.setAttribute("aria-current", String(n === i)); });
        paintDetail();
      } }, el("b", { text: f.title }), el("span", { class: "muted", text: f.every + " · " + f.entries.length + " entries" })));
    });
    view.appendChild(el("div", { class: "feeds" }, list, detail));
    paintDetail();
  }

  /* ---------- link grabber ---------- */
  function grabber(view) {
    view.appendChild(head("Link grabber"));
    var address = el("input", { type: "url", id: "grab-url", value: grabAddress, dir: "ltr" });
    var depth = el("select", { id: "grab-depth" }, ["This page only", "1 level of links", "2 levels of links"].map(function (t) { return el("option", { text: t }); }));
    var results = el("div");
    function find() {
      grabAddress = address.value.trim();
      if (!/^https?:\/\//i.test(grabAddress)) { address.setAttribute("aria-invalid", "true"); address.focus(); W.toast("Enter a web address"); return; }
      address.removeAttribute("aria-invalid");
      var base = grabAddress.replace(/\/?$/, "/");
      var files = [["sample-linux-13.1-amd64.iso", 3819 * MB], ["sample-linux-13.1-arm64.iso", 2980 * MB], ["sample-release-notes.txt", 20480], ["sample-checksums.sha256", 4096], ["sample-source.tar.xz", 142 * MB], ["sample-manual.pdf", 4.1 * MB], ["sample-screenshot-1.png", 0.8 * MB], ["sample-screenshot-2.png", 0.9 * MB], ["sample-intro.mp4", 86 * MB]];
      var checks = [];
      var filter = el("input", { type: "search", "aria-label": "Filter links", placeholder: "Filter, for example .iso" });
      var add = el("button", { type: "button", class: "btn btn-primary" });
      var tbody = el("tbody");
      function paint() {
        var n = checks.filter(function (c) { return c.box.checked && !c.tr.hidden; }).length;
        add.textContent = "Add " + n + (n === 1 ? " download" : " downloads");
        add.disabled = !n || st.offline;
      }
      files.forEach(function (f) {
        var box = el("input", { type: "checkbox", "aria-label": "Select " + f[0] });
        box.addEventListener("change", paint);
        var tr = el("tr", null, el("td", { style: "width:32px;max-width:32px" }, box),
          el("td", { title: base + f[0], text: f[0] }), el("td", { class: "opt", text: base + f[0], title: base + f[0] }), el("td", { class: "num" }, el("bdi", { dir: "ltr", text: W.fmtSize(f[1]) })));
        checks.push({ box: box, tr: tr, f: f });
        tbody.appendChild(tr);
      });
      filter.addEventListener("input", function () {
        checks.forEach(function (c) { c.tr.hidden = c.f[0].toLowerCase().indexOf(filter.value.toLowerCase()) < 0; });
        paint();
      });
      var all = el("input", { type: "checkbox", "aria-label": "Select all shown" });
      all.addEventListener("change", function () { checks.forEach(function (c) { if (!c.tr.hidden) c.box.checked = all.checked; }); paint(); });
      add.addEventListener("click", function () {
        var picked = checks.filter(function (c) { return c.box.checked && !c.tr.hidden; });
        W.items = picked.map(function (c, i) {
          return { id: "g" + Date.now() + i, name: c.f[0], size: c.f[1], done: 0, state: "queued", queue: "main", category: "general", folder: "/downloads", url: base + c.f[0], speed: 0, baseSpeed: 2 * MB, up: 0, torrent: false, error: "", short: "", resume: true, connections: 6, ratio: null, description: "", added: new Date(2026, 11, 30, 14, 12).getTime() + i };
        }).concat(W.items);
        W.updateSidebar(); W.toast("Added " + picked.length);
        checks.forEach(function (c) { c.box.checked = false; }); all.checked = false; paint();
      });
      W.clear(results);
      results.appendChild(el("div", { class: "tool-form" }, el("div", { class: "field wide" }, filter), add));
      results.appendChild(el("p", { class: "muted", style: "margin-bottom:8px", role: "status", text: files.length + " links found" }));
      results.appendChild(el("div", { class: "tool-card" }, el("table", { class: "dtable", "aria-label": "Links found" },
        el("thead", null, el("tr", null, el("th", { style: "width:32px" }, all), el("th", { text: "Name" }), el("th", { class: "opt", text: "Address" }), el("th", { class: "num", text: "Size" }))), tbody)));
      paint();
    }
    var form = el("form", { class: "tool-form" },
      el("div", { class: "field wide" }, el("label", { for: "grab-url", text: "Address" }), address),
      el("div", { class: "field" }, el("label", { for: "grab-depth", text: "Depth" }), depth),
      el("button", { type: "submit", class: "btn btn-primary", text: "Find links" }));
    form.noValidate = true;
    form.addEventListener("submit", function (e) { e.preventDefault(); find(); });
    view.appendChild(el("div", { class: "view-scroll" }, el("div", { class: "tool-wrap" }, form, results)));
    find();
  }

  /* ---------- statistics ---------- */
  function stats(view) {
    view.appendChild(head("Statistics"));
    function bars(title, heads, data) {
      var max = Math.max.apply(null, data.map(function (d) { return d[1]; }));
      return el("div", { style: "margin-bottom:24px" }, el("h2", { style: "font-size:14px;margin-bottom:8px", text: title }),
        tableOf([{ t: heads }, { t: "Downloaded", cls: "num" }, { t: "Uploaded", cls: "num opt" }, { t: "Files", cls: "num" }, { t: "Share of largest", cls: "barcol" }],
          data.map(function (d) {
            var bar = el("span", { class: "simple-bar" });
            bar.style.width = (d[1] / max * 100) + "%";
            return el("tr", null, el("td", { text: d[0] }), el("td", { class: "num" }, el("bdi", { dir: "ltr", text: W.fmtSize(d[1] * GB) })),
              el("td", { class: "num opt" }, el("bdi", { dir: "ltr", text: W.fmtSize(d[2] * GB) })), el("td", { class: "num", text: String(d[3]) }), el("td", { class: "barcol" }, bar));
          }), title));
    }
    view.appendChild(el("div", { class: "view-scroll" }, el("div", { class: "tool-wrap" },
      bars("By period", "Period", [["Today", 6.4, 0.6, 4], ["This week", 38.2, 4.1, 19], ["This month", 164.5, 22.7, 87], ["All time", 1240, 310, 912]]),
      bars("By category, this month", "Category", [["Video", 82.1, 14.2, 18], ["Compressed", 41.7, 3.9, 31], ["General", 29.3, 4.4, 14], ["Programs", 6.2, 0.2, 9], ["Documents", 3.1, 0, 12], ["Music", 2.1, 0, 3]]),
      el("p", { class: "muted", text: "Only totals the server records. Sample figures." }))));
  }

  /* ---------- server files ---------- */
  var TREE = { "downloads": { "compressed": { "sample-fonts-collection.zip": 41.3, "sample-3d-model-pack.7z": 760 }, "documents": { "sample-documentation.pdf": 4.1, "sample-training-slides.pdf": 12.6, "sample-release-notes.txt": 0.02 }, "video": { "sample-timelapse-city.mkv": 2210, "sample-lecture-series-week-03.mp4": 512 }, "music": { "sample-album-field-recordings.flac": 612 }, "sample-drone-panorama.jpg": 22.7, "sample-firmware-4.2.bin": 16 } };

  function files(view) {
    view.appendChild(head("Server files"));
    var box = el("div", { class: "tool-wrap" });
    function paint(focusFirst) {
      W.clear(box);
      var node = TREE;
      path.forEach(function (p) { node = node[p]; });
      var crumbs = el("nav", { class: "crumbs", "aria-label": "Folder" }, el("button", { type: "button", class: "btn btn-small btn-quiet", text: "Allowed folders", onclick: function () { path = []; paint(true); } }));
      path.forEach(function (p, i) {
        crumbs.appendChild(W.icon("chevron", "ic-16"));
        crumbs.appendChild(el("button", { type: "button", class: "btn btn-small btn-quiet", text: p, onclick: function () { path = path.slice(0, i + 1); paint(true); } }));
      });
      box.appendChild(crumbs);
      var preview = el("div", { class: "preview-box", hidden: true, style: "margin-bottom:12px" });
      box.appendChild(preview);
      var names = Object.keys(node).sort(function (a, b) { return (typeof node[b] === "object") - (typeof node[a] === "object") || a.localeCompare(b); });
      box.appendChild(tableOf([{ t: "Name" }, { t: "Size", cls: "num" }], names.map(function (n) {
        var dir = typeof node[n] === "object";
        var b = el("button", { type: "button", class: "btn btn-small btn-quiet", title: n, style: "max-width:100%" },
          dir ? W.icon("folder", "ic-16") : W.tile(W.kindOf({ name: n }), true), el("span", { text: n, style: "overflow:hidden;text-overflow:ellipsis" }));
        b.addEventListener("click", function () {
          if (dir) { path.push(n); paint(true); return; }
          W.clear(preview); preview.hidden = false;
          preview.appendChild(W.tile(W.kindOf({ name: n })));
          preview.appendChild(el("strong", { text: n }));
          preview.appendChild(el("span", { class: "muted", text: W.fmtSize(node[n] * MB) + " · preview is not part of this mock-up" }));
          preview.appendChild(el("button", { type: "button", class: "btn btn-primary", onclick: W.notBuilt }, W.icon("todevice", "ic-16"), el("span", { text: "Download to this device" })));
          preview.scrollIntoView({ block: "nearest" });
        });
        return el("tr", null, el("td", null, b), el("td", { class: "num" }, dir ? "—" : el("bdi", { dir: "ltr", text: W.fmtSize(node[n] * MB) })));
      }), "Files"));
      if (focusFirst) { var f = box.querySelector("tbody button"); if (f) f.focus(); }
    }
    paint();
    view.appendChild(el("div", { class: "view-scroll" }, box));
  }

  var VIEWS = { feeds: feeds, grabber: grabber, stats: stats, files: files };
  W.openTool = function (id, address) {
    if (st.offline) { W.toast("Tools need the server"); return; }
    if (address) grabAddress = address;
    st.tool = VIEWS[id] ? id : "feeds";
    var view = W.clear(W.$("#view-tool"));
    VIEWS[st.tool](view);
    W.showPage("tool");
    W.closeDrawer();
    W.setText(W.$("#pb-view-name"), W.toolList.filter(function (t) { return t.id === st.tool; })[0].name);
  };
})();
