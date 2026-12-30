/* Dialog lifecycle (shared modal contract), menus / bottom sheets, confirm, prompt, speed panel. */
(function () {
  "use strict";
  var W = window.WM, el = W.el;

  /*
   * One lifecycle for every modal: backdrop and Escape close, a drag that starts inside does not,
   * closing never submits anything, and focus returns to the opener (or a fallback).
   */
  W.modal = function (dlg, opts) {
    opts = opts || {};
    var opener = opts.opener || document.activeElement;
    var downOutside = false, done = false;
    function outside(e) {
      if (e.target !== dlg) return false;
      var r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    }
    function onDown(e) { downOutside = outside(e); }
    function onClick(e) { if (downOutside && outside(e)) close(); downOutside = false; }
    function cleanup() {
      if (done) return;
      done = true;
      dlg.removeEventListener("mousedown", onDown);
      dlg.removeEventListener("click", onClick);
      dlg.removeEventListener("close", cleanup);
      if (opts.onClose) opts.onClose();
      if (opts.remove) dlg.remove();
      if (opts.restore === false) return;
      var target = opener && opener.isConnected && opener !== document.body && !opener.closest("[hidden]") ? opener : (opts.fallback ? opts.fallback() : null);
      if (target) target.focus({ preventScroll: true });
    }
    function close() { if (dlg.open) dlg.close(); cleanup(); }
    dlg.addEventListener("mousedown", onDown);
    dlg.addEventListener("click", onClick);
    dlg.addEventListener("close", cleanup);
    if (!dlg.isConnected) document.body.appendChild(dlg);
    dlg.showModal();
    return close;
  };

  /* ---------- menus ---------- */
  var closeCurrentMenu = null;
  W.closeMenu = function () { if (closeCurrentMenu) closeCurrentMenu(); };

  /*
   * items: {label, icon, action, disabled: "reason", check: true|false, submenu: [..], danger}
   *        {sep:true} {heading:"…"}
   * opts: {x, y} or {anchor}, returnFocus, label
   */
  W.menu = function (items, opts) {
    W.closeMenu();
    var dlg = el("dialog", { class: "menu", "aria-label": opts.label || "Menu" });
    var stack = [];
    var opener = opts.returnFocus || opts.anchor || document.activeElement;
    var close;

    function render(list, title, focusFirst) {
      W.clear(dlg);
      if (stack.length) {
        dlg.appendChild(el("div", { class: "menu-head" },
          el("button", { type: "button", "aria-label": "Back", onclick: back }, W.icon("back", "ic-16")),
          el("span", { text: title })));
      }
      var box = el("div", { class: "menu-scroll", role: "menu" });
      list.forEach(function (it) {
        if (it.sep) { box.appendChild(el("hr", { class: "menu-sep" })); return; }
        if (it.heading) { box.appendChild(el("div", { class: "menu-label", text: it.heading })); return; }
        var checkable = it.check !== undefined;
        var b = el("button", {
          type: "button", class: "mi" + (it.danger ? " danger" : ""),
          role: checkable ? (it.radio ? "menuitemradio" : "menuitemcheckbox") : "menuitem",
          tabindex: "-1",
          "aria-checked": checkable ? String(!!it.check) : null,
          "aria-disabled": it.disabled ? "true" : null,
          "aria-haspopup": it.submenu ? "menu" : null
        },
          checkable ? el("span", { class: "mi-check" }, it.check ? W.icon("complete", "ic-16") : null) : null,
          it.icon ? W.icon(it.icon, "ic-16") : null,
          el("span", { class: "mi-text" }, el("span", { text: it.label }), it.disabled ? el("span", { class: "mi-why", text: it.disabled }) : null),
          it.submenu ? W.icon("chevron", "ic-16") : null);
        b.addEventListener("click", function () {
          if (it.disabled) return;
          if (it.submenu) {
            stack.push({ list: list, title: title, label: it.label });
            render(it.submenu, it.label, true);
            place();
            return;
          }
          if (it.keepOpen) { it.action(); return; }
          close();
          if (it.action) it.action();
        });
        b._item = it;
        box.appendChild(b);
      });
      dlg.appendChild(box);
      if (focusFirst) {
        var first = dlg.querySelector('.mi:not([aria-disabled="true"])') || dlg.querySelector(".mi");
        if (first) first.focus();
      }
    }
    function back() {
      var prev = stack.pop();
      if (!prev) return;
      render(prev.list, prev.title, false);
      place();
      var b = W.$$(".mi", dlg).filter(function (n) { return n._item.label === prev.label; })[0];
      if (b) b.focus();
    }
    function place() {
      if (W.isPhone()) { dlg.style.left = dlg.style.top = ""; return; }
      var w = dlg.offsetWidth, h = dlg.scrollHeight;
      var vw = window.innerWidth, vh = window.innerHeight;
      var x, y;
      if (opts.anchor && opts.anchor.isConnected) {
        var r = opts.anchor.getBoundingClientRect();
        var rtl = document.documentElement.dir === "rtl";
        x = rtl ? r.left : r.right - w;
        if (!rtl && x < 8) x = r.left;
        if (rtl && x + w > vw - 8) x = r.right - w;
        y = r.bottom + 2;
        if (y + h > vh - 8 && r.top - h - 2 > 8) y = r.top - h - 2;
      } else {
        x = opts.x; y = opts.y;
        if (document.documentElement.dir === "rtl") x -= w;
      }
      x = Math.max(8, Math.min(x, vw - w - 8));
      y = Math.max(8, Math.min(y, vh - Math.min(h, vh - 16) - 8));
      dlg.style.left = x + "px";
      dlg.style.top = y + "px";
    }

    dlg.addEventListener("keydown", function (e) {
      var btns = W.$$(".mi", dlg);
      var i = btns.indexOf(document.activeElement);
      var rtl = document.documentElement.dir === "rtl";
      var fwd = rtl ? "ArrowLeft" : "ArrowRight", bwd = rtl ? "ArrowRight" : "ArrowLeft";
      if (e.key === "ArrowDown") { e.preventDefault(); if (btns.length) btns[(i + 1) % btns.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); if (btns.length) btns[(i - 1 + btns.length) % btns.length].focus(); }
      else if (e.key === "Home") { e.preventDefault(); if (btns[0]) btns[0].focus(); }
      else if (e.key === "End") { e.preventDefault(); if (btns.length) btns[btns.length - 1].focus(); }
      else if (e.key === fwd && i >= 0 && btns[i]._item.submenu) { e.preventDefault(); btns[i].click(); }
      else if (e.key === bwd && stack.length) { e.preventDefault(); back(); }
      else if (e.key === "Tab") { e.preventDefault(); close(); }
    });
    dlg.addEventListener("contextmenu", function (e) { e.preventDefault(); if (e.target === dlg) close(); });

    render(items, "", false);
    document.body.appendChild(dlg);
    if (opts.anchor) opts.anchor.setAttribute("aria-expanded", "true");
    close = W.modal(dlg, {
      opener: opener, remove: true, fallback: opts.fallback,
      onClose: function () {
        closeCurrentMenu = null;
        if (opts.anchor) opts.anchor.removeAttribute("aria-expanded");
      }
    });
    closeCurrentMenu = close;
    place();
    var first = dlg.querySelector('.mi:not([aria-disabled="true"])') || dlg.querySelector(".mi");
    if (first) first.focus();
    return close;
  };

  /* ---------- small dialogs ---------- */
  W.box = function (title, bodyNodes, footNodes, opts) {
    var id = "h" + Math.random().toString(36).slice(2);
    var dlg = el("dialog", { class: "box", "aria-labelledby": id });
    var close;
    dlg.appendChild(el("div", { class: "dlg-head" }, el("h2", { id: id, text: title }),
      W.iconBtn("close", "Close", function () { close(); })));
    dlg.appendChild(el("div", { class: "dlg-body" }, bodyNodes));
    if (footNodes) dlg.appendChild(el("div", { class: "dlg-foot" }, footNodes));
    opts = opts || {};
    opts.remove = true;
    close = W.modal(dlg, opts);
    return { dlg: dlg, close: close };
  };

  W.confirm = function (o) {
    var check = null, body = [];
    (o.lines || []).forEach(function (l) { body.push(el("p", { class: l.strong ? "name-text" : null, text: l.strong ? l.strong : l, dir: l.strong ? "auto" : null })); });
    if (o.check) {
      check = el("input", { type: "checkbox" });
      body.push(el("label", { class: "check" }, check, el("span", { text: o.check })));
    }
    var box;
    var cancel = el("button", { type: "button", class: "btn", text: "Cancel", onclick: function () { box.close(); } });
    var ok = el("button", { type: "button", class: "btn " + (o.danger ? "btn-danger" : "btn-primary"), text: o.ok, onclick: function () { var c = check && check.checked; box.close(); o.then(c); } });
    box = W.box(o.title, body, [cancel, ok], { fallback: o.fallback });
    cancel.focus();
  };

  W.prompt = function (o) {
    var input = el("input", { type: "text", value: o.value || "", dir: "auto", id: "prompt-input", placeholder: o.placeholder || "" });
    var box;
    function submit() {
      var v = input.value.trim();
      if (!v) { input.setAttribute("aria-invalid", "true"); input.focus(); return; }
      box.close(); o.then(v);
    }
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); submit(); } });
    box = W.box(o.title, [el("div", { class: "field" }, el("label", { for: "prompt-input", text: o.label }), input)], [
      el("button", { type: "button", class: "btn", text: "Cancel", onclick: function () { box.close(); } }),
      el("button", { type: "button", class: "btn btn-primary", text: o.ok || "Save", onclick: submit })
    ]);
    input.focus(); input.select();
  };

  /* ---------- speed panel ---------- */
  var speedUpdate = null;
  W.speedPanelTick = function () { if (speedUpdate) speedUpdate(); };
  W.openSpeedPanel = function (anchor) {
    var limit = W.state.globalLimit;
    var on = el("input", { type: "checkbox", checked: limit.on, id: "sp-on" });
    var val = el("input", { type: "number", min: "1", value: limit.value, "aria-label": "Speed limit in KB per second", disabled: !limit.on });
    on.addEventListener("change", function () { limit.on = on.checked; val.disabled = !on.checked; });
    val.addEventListener("input", function () { var n = parseInt(val.value, 10); if (n > 0) limit.value = n; });
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "sp-graph");
    svg.setAttribute("viewBox", "0 0 59 60");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-label", "Download speed over the last 60 seconds");
    svg.setAttribute("role", "img");
    var line = document.createElementNS(ns, "polyline");
    svg.appendChild(line);
    var peak = el("bdi", { dir: "ltr" }), now = el("bdi", { dir: "ltr" });
    var dlg = el("dialog", { class: "speed-panel", "aria-label": "Speed" },
      el("div", { class: "sp-row" }, el("label", { class: "check" }, on, el("span", { text: "Limit total speed" }))),
      el("div", { class: "sp-row" }, val, el("span", { text: "KB/s" })),
      el("div", { class: "sp-row" }, el("span", { text: "Free on server:" }), el("strong", null, el("bdi", { dir: "ltr", text: "305.47 GB" }))),
      el("div", null, svg, el("div", { class: "sp-cap" }, el("span", null, "Last 60 s, now ", now), el("span", null, "Peak ", peak))));
    speedUpdate = function () {
      var s = W.state.speedSamples;
      var max = Math.max.apply(null, s.concat([1]));
      line.setAttribute("points", s.map(function (v, i) { return (59 - (s.length - 1 - i)) + "," + (58 - v / max * 54).toFixed(1); }).join(" "));
      peak.textContent = W.fmtSpeed(s.length ? max : 0);
      now.textContent = W.fmtSpeed(s.length ? s[s.length - 1] : 0);
    };
    speedUpdate();
    document.body.appendChild(dlg);
    anchor.setAttribute("aria-expanded", "true");
    W.modal(dlg, { opener: anchor, remove: true, onClose: function () { speedUpdate = null; anchor.removeAttribute("aria-expanded"); } });
    if (!W.isPhone()) {
      var r = anchor.getBoundingClientRect(), w = dlg.offsetWidth;
      var x = document.documentElement.dir === "rtl" ? r.left : r.right - w;
      dlg.style.left = Math.max(8, Math.min(x, window.innerWidth - w - 8)) + "px";
      dlg.style.top = (r.bottom + 4) + "px";
    }
  };
})();
