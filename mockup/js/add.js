/* The one Add dialog. Kept in memory so drafts survive closing; secrets are cleared. */
(function () {
  "use strict";
  var W = window.WM, el = W.el, st = W.state, MB = W.units.MB;
  var ui = null;            // built once
  var seq = 0;              // ignore late answers
  var serial = 0;

  var TYPES = [["link", "Link"], ["video", "Video page"], ["gallery", "Gallery"], ["feed", "Feed"], ["page", "Web page"]];

  function lines(text) { return text.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean); }
  function fileName(url) {
    var path = url.split(/[?#]/)[0].replace(/\/+$/, "");
    var part = path.split("/").pop() || "download";
    try { return decodeURIComponent(part); } catch (e) { return part; }
  }
  function valid(u) { return /^(https?|ftps?):\/\/[^\s/]+/i.test(u) || /^magnet:\?/i.test(u); }
  function fakeSize(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973; return (12 + h % 1900) * MB; }

  function detect(text, file) {
    if (file) return { type: "torrent", name: file };
    var list = lines(text);
    if (!list.length) return { type: "none" };
    if (list.length > 1) return { type: "many", list: list };
    var u = list[0];
    if (/^magnet:\?/i.test(u)) {
      var dn = /[?&]dn=([^&]+)/.exec(u), name = "";
      if (dn) { try { name = decodeURIComponent(dn[1].replace(/\+/g, " ")); } catch (e) { name = dn[1]; } }
      return { type: "magnet", name: name, url: u };
    }
    var pat = /\[(\d+)-(\d+)\]/.exec(u);
    if (pat && valid(u)) return { type: "pattern", url: u, from: +pat[1], to: +pat[2], digits: pat[1].length, token: pat[0] };
    if (!valid(u)) return { type: "invalid" };
    if (/\.torrent($|\?)/i.test(u)) return { type: "torrent", name: fileName(u), url: u };
    var path = u.replace(/^[a-z]+:\/\/[^/]+/i, "").split(/[?#]/)[0];
    var file_ = /\.[a-z0-9]{2,8}$/i.test(path) && !/\.(html?|php|aspx?)$/i.test(path);
    if (!file_ && /video/i.test(u)) return { type: "video", url: u };
    if (!file_ && /gallery/i.test(u)) return { type: "gallery", url: u };
    if (/feed|\/rss|\.xml($|\?)/i.test(u)) return { type: "feed", url: u };
    if (!file_) return { type: "page", url: u };
    return { type: "link", url: u };
  }

  function build() {
    var s = { file: "", treat: "", det: { type: "none" }, ready: true, catTouched: false, folderTouched: false, checks: [], dupOk: false, consentAsked: false, consent: false };

    var area = el("textarea", { id: "add-text", rows: "1", spellcheck: "false", dir: "ltr", placeholder: "https://…, magnet:…, or several links, one per line" });
    var detectBox = el("div", { class: "detect", "aria-live": "polite", hidden: true });
    var choose = el("button", { type: "button", class: "btn btn-small", onclick: function () { s.file = "sample-dataset.torrent"; area.value = ""; changed(); } }, W.icon("folder", "ic-16"), el("span", { text: "Choose torrent file" }));
    var discard = el("button", { type: "button", class: "btn-link", text: "Discard draft", hidden: true, onclick: function () { reset(); area.focus(); } });

    var cat = el("select", { id: "add-cat" }, W.categories.map(function (c) { return el("option", { value: c.id, text: c.name }); }));
    var folder = el("input", { type: "text", id: "add-folder", dir: "ltr", value: "/downloads" });
    var start = el("select", { id: "add-start" }, el("option", { value: "now", text: "Now" }), el("option", { value: "paused", text: "Add paused" }),
      W.queues.map(function (q) { return el("option", { value: q.id, text: "In " + q.name }); }));
    cat.addEventListener("change", function () {
      s.catTouched = true;
      if (!s.folderTouched) folder.value = W.categories.filter(function (c) { return c.id === cat.value; })[0].folder;
    });
    folder.addEventListener("input", function () { s.folderTouched = true; });
    function field(label, ctl, wide) {
      var id = ctl.id || (ctl.id = "add-f" + (++serial));
      return el("div", { class: "field" + (wide ? " wide" : "") }, el("label", { for: id, text: label }), ctl);
    }
    var adv = {
      name: el("input", { type: "text", dir: "auto" }),
      description: el("input", { type: "text", dir: "auto" }),
      user: el("input", { type: "text", autocomplete: "off" }),
      pass: el("input", { type: "password", autocomplete: "new-password" }),
      referrer: el("input", { type: "url", dir: "ltr" }),
      agent: el("input", { type: "text", dir: "ltr" }),
      headers: el("textarea", { rows: "2", dir: "ltr", placeholder: "Name: value" }),
      connections: el("input", { type: "number", min: "1", max: "32", value: "8" }),
      limit: el("input", { type: "number", min: "0", placeholder: "No limit" }),
      checksum: el("input", { type: "text", dir: "ltr", placeholder: "sha256:…" })
    };
    var moreOpen = W.store.get("add-more") === "1";
    var moreBox = el("div", { class: "grid2", id: "add-more" },
      field("File name", adv.name), field("Description", adv.description),
      field("Username", adv.user), field("Password", adv.pass),
      field("Referrer", adv.referrer), field("User agent", adv.agent),
      field("Extra headers", adv.headers, true),
      field("Connections", adv.connections), field("Speed limit (KB/s)", adv.limit),
      field("Checksum", adv.checksum, true));
    var moreBtn = el("button", { type: "button", class: "more-toggle", "aria-controls": "add-more" }, W.icon("chevron", "ic-16"), el("span", { text: "More options" }));
    function paintMore() {
      moreBox.hidden = !moreOpen;
      moreBtn.setAttribute("aria-expanded", String(moreOpen));
      moreBtn.replaceChild(W.icon(moreOpen ? "chevron-down" : "chevron", "ic-16"), moreBtn.firstChild);
    }
    moreBtn.addEventListener("click", function () { moreOpen = !moreOpen; W.store.set("add-more", moreOpen ? "1" : "0"); paintMore(); });

    var main = el("button", { type: "button", class: "btn btn-primary", onclick: submit });
    var alt = el("button", { type: "button", class: "btn", text: "Save page", hidden: true, onclick: function () { s.treat = "link"; changed(true); submit(); } });
    var cancel = el("button", { type: "button", class: "btn", text: "Cancel", onclick: function () { ui.close(); } });

    var dlg = el("dialog", { class: "add", "aria-labelledby": "add-title" },
      el("div", { class: "dlg-head" }, el("h2", { id: "add-title", text: "Add download" }), W.iconBtn("close", "Close", function () { ui.close(); })),
      el("div", { class: "dlg-body" },
        el("div", { class: "field add-field" }, el("label", { for: "add-text", text: "Address" }), area),
        el("div", { class: "add-row" }, choose, el("span", { class: "grow" }), discard),
        detectBox,
        el("div", { class: "grid2" }, field("Category", cat), field("Start", start), field("Folder on the server", folder, true)),
        moreBtn, moreBox),
      el("div", { class: "dlg-foot" }, cancel, alt, main));
    paintMore();

    function grow() {
      var max = 8 * 20 + 14;
      area.style.height = "auto";
      var h = Math.max(W.isPhone() ? 40 : 32, Math.min(area.scrollHeight + 2, max));
      area.style.height = h + "px";
    }

    function suggest(name) {
      if (s.catTouched || !name) return;
      var kind = W.kindOf({ name: name });
      var c = W.categories.filter(function (x) { return x.kind === kind && x.id !== "general"; })[0] || W.categories[0];
      cat.value = c.id;
      if (!s.folderTouched) folder.value = c.folder;
    }

    function changed(keepTreat) {
      if (!keepTreat) { s.treat = ""; s.dupOk = false; s.consentAsked = false; s.consent = false; }
      var det = detect(area.value, s.file);
      if (s.treat && det.url) det = { type: s.treat, url: det.url };
      s.det = det;
      s.checks = [];
      discard.hidden = !(area.value || s.file || adv.name.value);
      grow();
      var token = ++seq;
      var needsServer = /^(link|video|gallery|feed|page|magnet)$/.test(det.type);
      s.ready = !needsServer;
      render();
      if (needsServer) setTimeout(function () {
        if (token !== seq) return;
        s.ready = true; render();
      }, det.type === "link" ? 600 : 1200);
    }

    function head(title, sub, icon, treatable) {
      var sel = null;
      if (treatable) {
        sel = el("select", { "aria-label": "Treat as" }, TYPES.map(function (t) { return el("option", { value: t[0], text: "Treat as: " + t[1] }); }));
        sel.value = s.det.type;
        sel.addEventListener("change", function () { s.treat = sel.value; changed(true); var n = detectBox.querySelector("select"); if (n) n.focus(); });
      }
      return el("div", { class: "detect-head" }, icon,
        el("div", { class: "grow" }, el("div", { class: "detect-title", dir: "auto", text: title, title: title }), sub ? el("div", { class: "detect-sub", text: sub }) : null), sel);
    }
    function checklist(entries, indent) {
      var box = el("div", { class: "checklist" });
      entries.forEach(function (e) {
        var c = el("input", { type: "checkbox", checked: !e.bad, disabled: !!e.hardBad });
        var entry = { box: c, data: e };
        s.checks.push(entry);
        c.addEventListener("change", paintButton);
        box.appendChild(el("label", { style: e.depth ? "padding-inline-start:" + (8 + e.depth * 20) + "px" : null }, c,
          e.kind ? W.tile(e.kind, true) : null,
          el("span", { class: "cl-name", dir: "auto", text: e.name, title: e.name }),
          e.bad ? el("span", { class: "cl-bad", text: e.bad }) : null,
          e.size ? el("bdi", { class: "cl-size", dir: "ltr", text: W.fmtSize(e.size) }) : null));
      });
      return box;
    }

    function render() {
      var d = s.det;
      W.clear(detectBox);
      s.checks = [];
      detectBox.hidden = d.type === "none";
      alt.hidden = true;
      choose.hidden = false;
      if (d.type === "none") { paintButton(); return; }

      if (d.type === "invalid") {
        detectBox.appendChild(head("Not an address yet", "Enter a link that starts with http, https, ftp or magnet.", W.icon("warning")));
      } else if (d.type !== "torrent" && d.type !== "many" && d.type !== "pattern" && d.type !== "magnet" && !s.ready && d.type !== "link") {
        detectBox.appendChild(head("Checking address…", "You can add it as a plain link without waiting.", W.icon("refresh")));
      } else if (d.type === "link") {
        var n = fileName(d.url), size = fakeSize(d.url);
        detectBox.appendChild(head(n, s.ready ? W.fmtSize(size) + " · can be resumed" : "Checking address…", W.tile(W.kindOf({ name: n })), true));
        suggest(n);
        var dup = W.items.filter(function (i) { return i.url === d.url; })[0];
        if (dup) {
          detectBox.appendChild(el("div", { class: "notice" }, W.icon("warning", "ic-16"),
            el("span", { class: "grow", text: s.dupOk ? "A second copy will be added." : "This link is already in your downloads." }),
            el("button", { type: "button", class: "btn btn-small", text: "Open existing", onclick: function () { ui.close(); W.openWindow(dup.id); } }),
            s.dupOk ? null : el("button", { type: "button", class: "btn btn-small", text: "Add a copy", onclick: function () { s.dupOk = true; render(); main.focus(); } })));
          s.dup = true;
        } else s.dup = false;
      } else if (d.type === "many") {
        var seen = {}, entries = d.list.map(function (u) {
          var bad = !valid(u) ? "Not a link" : seen[u] ? "Duplicate" : "";
          seen[u] = true;
          return { name: bad === "Not a link" ? u : fileName(u), url: u, size: bad ? 0 : fakeSize(u), bad: bad, hardBad: bad === "Not a link" };
        });
        var good = entries.filter(function (e) { return !e.bad; }).length;
        detectBox.appendChild(head(d.list.length + " lines", good + " downloadable, " + (d.list.length - good) + " marked below", W.icon("link")));
        detectBox.appendChild(checklist(entries));
      } else if (d.type === "pattern") {
        var from = el("input", { type: "number", value: d.from, min: "0" }), to = el("input", { type: "number", value: d.to, min: "0" }), digits = el("input", { type: "number", value: d.digits, min: "1", max: "9" });
        var first = el("bdi", { dir: "ltr" }), last = el("bdi", { dir: "ltr" });
        var paint = function () {
          d.from = +from.value; d.to = +to.value; d.digits = +digits.value;
          function at(n) { var t = String(n); while (t.length < d.digits) t = "0" + t; return d.url.replace(d.token, t); }
          first.textContent = at(d.from); last.textContent = at(d.to);
          paintButton();
        };
        [from, to, digits].forEach(function (i) { i.addEventListener("input", paint); });
        detectBox.appendChild(head("Numbered pattern", "One download for each number", W.icon("queue")));
        detectBox.appendChild(el("div", { class: "add-row" }, field("From", from), field("To", to), field("Digits", digits)));
        detectBox.appendChild(el("div", { class: "detect-sub", style: "overflow-wrap:anywhere" }, "First: ", first, el("br"), "Last: ", last));
        paint();
      } else if (d.type === "magnet") {
        detectBox.appendChild(head(d.name || "Magnet link", s.ready ? "3 files · 1.24 GB" : "Getting file list…", W.icon("magnet")));
        if (s.ready) detectBox.appendChild(checklist([
          { name: "readme.txt", size: 2048, kind: "document" }, { name: "sample-footage.mkv", size: 1180 * MB, kind: "video" }, { name: "sample-captions.csv", size: 90 * MB, kind: "document" }]));
      } else if (d.type === "torrent") {
        var files = [
          { name: "sample-dataset/readme.txt", size: 4096, kind: "document" },
          { name: "sample-dataset/measurements-2026.csv", size: 640 * MB, kind: "document" },
          { name: "sample-dataset/images/overview.png", size: 12 * MB, kind: "image", depth: 1 },
          { name: "sample-dataset/images/detail.png", size: 9 * MB, kind: "image", depth: 1 }];
        detectBox.appendChild(head(d.name, "Torrent file · 305.47 GB free on the server", W.icon("magnet")));
        detectBox.appendChild(checklist(files));
        detectBox.appendChild(el("div", { class: "add-row" }, el("span", { class: "detect-sub", id: "add-selsize" }),
          el("span", { class: "grow" }),
          s.file ? el("button", { type: "button", class: "btn-link", text: "Remove file", onclick: function () { s.file = ""; changed(); area.focus(); } }) : null));
        if (s.consentAsked) {
          var c = el("input", { type: "checkbox", id: "add-consent", checked: s.consent });
          c.addEventListener("change", function () { s.consent = c.checked; paintButton(); });
          detectBox.appendChild(el("div", { class: "notice" }, W.icon("warning", "ic-16"),
            el("label", { class: "check grow" }, c, el("span", { text: "Some of these files already exist in the folder. Check them and use the existing data." }))));
        }
      } else if (d.type === "video") {
        var playlist = /playlist|list=/i.test(d.url);
        suggest("video.mp4");
        detectBox.appendChild(head(playlist ? "Sample playlist: open source workshops" : "Sample video: building a download manager", playlist ? "Playlist · 5 videos" : "Video page · 14:32", W.tile("video"), true));
        if (/missing/i.test(d.url)) detectBox.appendChild(el("div", { class: "notice" }, W.icon("warning", "ic-16"),
          el("span", { class: "grow", text: "The video extractor helper isn't set up." }),
          el("button", { type: "button", class: "btn btn-small", text: "Media helper settings", onclick: function () { ui.close(); W.openSettings("media"); } })));
        var q = el("select", null, ["1080p · MP4 · 412 MB", "720p · MP4 · 236 MB", "480p · MP4 · 128 MB", "Audio only · M4A · 14 MB"].map(function (t) { return el("option", { text: t }); }));
        detectBox.appendChild(field("Quality", q));
        if (playlist) detectBox.appendChild(checklist([1, 2, 3, 4, 5].map(function (i) { return { name: "sample-workshop-part-" + i + ".mp4", size: (180 + i * 23) * MB, kind: "video" }; })));
      } else if (d.type === "gallery") {
        detectBox.appendChild(head("Sample gallery", "Gallery · 24 items", W.tile("image"), true));
        var g = [];
        for (var i = 1; i <= 24; i++) g.push({ name: "sample-photo-" + (i < 10 ? "0" : "") + i + ".jpg", size: (2 + i % 5) * MB, kind: "image" });
        detectBox.appendChild(checklist(g));
      } else if (d.type === "feed") {
        detectBox.appendChild(head("Sample project releases", "Feed · 3 recent entries", W.icon("feed"), true));
        var ul = el("div", { class: "checklist" }, ["sample-linux-13.1-amd64.iso", "sample-linux-13.0-amd64.iso", "sample-linux-12.9-amd64.iso"].map(function (n) { return el("label", null, el("span", { class: "cl-name", text: n })); }));
        detectBox.appendChild(ul);
        detectBox.appendChild(field("Check for new entries", el("select", null, ["Every hour", "Every 6 hours", "Every day"].map(function (t) { return el("option", { text: t }); }))));
      } else if (d.type === "page") {
        detectBox.appendChild(head("This is a web page", "Find the links on it, or save the page itself.", W.icon("link"), true));
        alt.hidden = false;
      }
      paintButton();
    }

    function picked() { return s.checks.filter(function (c) { return c.box.checked; }); }
    function paintButton() {
      var d = s.det, label = "Add download", on = true;
      var n = picked().length;
      if (d.type === "none" || d.type === "invalid") on = false;
      else if (d.type === "many") { label = "Add " + n + (n === 1 ? " download" : " downloads"); on = n > 0; }
      else if (d.type === "pattern") { var count = d.to - d.from + 1; label = "Add " + (count > 0 ? count : 0) + " downloads"; on = count > 0 && count <= 1000; }
      else if (d.type === "magnet") { label = "Add torrent"; on = !s.ready || n > 0; }
      else if (d.type === "torrent") {
        label = "Add torrent"; on = n > 0 && (!s.consentAsked || s.consent);
        var sum = picked().reduce(function (a, c) { return a + c.data.size; }, 0);
        var out = detectBox.querySelector("#add-selsize");
        if (out) out.textContent = n + " of " + s.checks.length + " files selected · " + W.fmtSize(sum);
      }
      else if (!s.ready) label = "Add download";
      else if (d.type === "video") { label = "Add video"; if (s.checks.length) { on = n > 0; label = "Add " + n + " videos"; } }
      else if (d.type === "gallery") { label = "Add " + n + " items"; on = n > 0; }
      else if (d.type === "feed") label = "Follow feed";
      else if (d.type === "page") label = "Find links";
      else if (d.type === "link" && s.dup && !s.dupOk) on = false;
      if (s.busy) { label = "Adding…"; on = false; }
      main.textContent = label;
      main.disabled = !on || st.offline;
      alt.hidden = !(d.type === "page" && s.ready);
    }

    function newItem(o) {
      var startV = start.value;
      var id = "n" + (++serial) + "-" + Date.now();
      var size = o.size || 0;
      var speed = (1.5 + (serial % 5)) * MB;
      return {
        id: id, name: o.name, size: size, done: 0, url: o.url, category: cat.value, folder: folder.value,
        state: startV === "now" ? "downloading" : startV === "paused" ? "stopped" : "queued",
        queue: startV === "now" || startV === "paused" ? "" : startV,
        speed: startV === "now" ? speed : 0, baseSpeed: speed, up: 0, torrent: !!o.torrent, folderItem: !!o.folderItem, seeding: false,
        peers: o.torrent ? 9 : 0, seeds: o.torrent ? 14 : 0, ratio: o.torrent ? 0 : null, error: "", short: "", resume: true, connections: 6,
        description: adv.description.value, added: new Date(2026, 11, 30, 14, 11).getTime() + serial * 1000
      };
    }

    function submit() {
      if (main.disabled) return;
      var d = s.det;
      if (d.type === "torrent" && !s.consentAsked) {
        s.consentAsked = true;
        var keep = s.checks.map(function (c) { return c.box.checked; });
        render();
        s.checks.forEach(function (c, i) { c.box.checked = keep[i]; });
        paintButton();
        var c = detectBox.querySelector("#add-consent");
        if (c) { c.scrollIntoView({ block: "nearest" }); c.focus(); }
        return;
      }
      if (d.type === "page" && s.ready) { var page = d.url; ui.close(); W.openTool("grabber", page); return; }
      if (d.type === "feed" && s.ready) {
        W.feeds.push({ id: "f" + Date.now(), title: "Sample project releases", url: d.url, every: "Every hour", checked: "just now", rules: "", entries: [["sample-linux-13.1-amd64.iso", "Today", "New"]] });
        reset(); ui.close(); W.toast("Following the feed"); return;
      }
      var made = [];
      if (d.type === "many") picked().forEach(function (c) { made.push(newItem({ name: c.data.name, url: c.data.url, size: c.data.size })); });
      else if (d.type === "pattern") {
        for (var i = d.from; i <= d.to; i++) {
          var t = String(i); while (t.length < d.digits) t = "0" + t;
          var u = d.url.replace(d.token, t);
          made.push(newItem({ name: fileName(u), url: u, size: fakeSize(u) }));
        }
      } else if (d.type === "torrent") made.push(newItem({ name: "sample-dataset", url: "magnet:?xt=urn:btih:abcdefabcdefabcdefabcdefabcdefabcdefabcd", size: picked().reduce(function (a, c) { return a + c.data.size; }, 0), torrent: true, folderItem: true }));
      else if (d.type === "magnet") made.push(newItem({ name: d.name || "sample-magnet-download", url: d.url, size: s.ready ? 1270 * MB : 0, torrent: true, folderItem: true }));
      else if ((d.type === "video" || d.type === "gallery") && s.ready) {
        if (s.checks.length) picked().forEach(function (c) { made.push(newItem({ name: c.data.name, url: d.url + "#" + c.data.name, size: c.data.size })); });
        else made.push(newItem({ name: "sample-video-building-a-download-manager.mp4", url: d.url, size: 412 * MB }));
      } else {
        var name = adv.name.value.trim() || fileName(d.url);
        if (s.dup) name = name.replace(/(\.[^.]+)?$/, " (2)$1");
        made.push(newItem({ name: name, url: d.url, size: fakeSize(d.url) }));
      }
      s.busy = true; paintButton();
      var sentText = area.value, sentFile = s.file;
      setTimeout(function () {
        s.busy = false;
        W.items = made.concat(W.items);
        if (st.mock === "empty") W.setMock("normal");
        // only clear the draft if it wasn't changed while the request was running
        if (area.value === sentText && s.file === sentFile) reset();
        if (dlg.open) ui.close();
        W.afterAction(); W.refresh(); W.updateSidebar();
        W.toast(made.length === 1 ? "Added" : "Added " + made.length);
      }, 500);
    }

    function reset() {
      s.file = ""; s.treat = ""; s.catTouched = false; s.folderTouched = false; s.dupOk = false; s.consentAsked = false; s.consent = false;
      area.value = ""; cat.value = "general"; folder.value = "/downloads"; start.value = "now";
      Object.keys(adv).forEach(function (k) { adv[k].value = k === "connections" ? "8" : ""; });
      changed();
    }

    area.addEventListener("input", function () { s.file = ""; changed(); });
    area.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
      else if (e.key === "Enter" && !e.shiftKey && lines(area.value).length === 1 && s.det.type === "link") { e.preventDefault(); submit(); }
    });
    changed();

    ui = {
      dlg: dlg, area: area, reset: reset, grow: grow,
      close: function () {},
      fill: function (text, file) {
        if (file) { s.file = file; area.value = ""; } else { s.file = ""; area.value = text; }
        changed();
      },
      clearSecrets: function () { adv.pass.value = ""; adv.headers.value = ""; },
      setMore: function (v) { moreOpen = v; paintMore(); },
      paint: paintButton
    };
  }

  W.openAdd = function (text, opts) {
    opts = opts || {};
    if (st.offline) { W.toast("Can't add while the server is unreachable"); return; }
    if (!ui) build();
    if (text || opts.file) ui.fill(text || "", opts.file);
    if (ui.dlg.open) return;
    var opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : W.$(W.isPhone() ? "#bottombar button" : "#btn-add");
    ui.close = W.modal(ui.dlg, { opener: opener, fallback: W.listFallbackFocus, onClose: ui.clearSecrets });
    ui.paint();
    ui.grow();
    ui.area.focus();
  };
  W.resetAddDraft = function () { if (ui) { if (ui.dlg.open) ui.close(); ui.reset(); ui.clearSecrets(); } };
  W.setAddMore = function (v) { if (ui) ui.setMore(v); };
})();
