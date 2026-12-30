'use strict';
// Live updates for the web page. No user-visible text; app.js supplies the callbacks.
window.MDMLive = (() => {
  let handlers = null;
  let socket = null;
  let active = false;
  let connected = false;
  let failures = 0;
  let gotFull = false;
  let reconnectTimer = null;
  let watchdogTimer = null;
  let lastMessage = 0;
  let watchId = null;
  let syncCounter = 0;
  const pending = new Map();
  let rows = new Map();
  let order = [];
  let rest = {};
  let haveFull = false;

  function notify(name, ...args) {
    const fn = handlers && handlers[name];
    if (typeof fn === 'function') fn(...args);
  }

  function buildData() {
    return { downloads: order.map((id) => rows.get(id)).filter(Boolean), ...rest };
  }

  function emit(info) {
    const data = buildData();
    notify('onData', data, info);
    return data;
  }

  function rejectPending() {
    for (const [, job] of pending) {
      clearTimeout(job.timer);
      job.reject(new Error('connection closed'));
    }
    pending.clear();
  }

  function applyFull(message) {
    const nextRows = new Map();
    const nextOrder = [];
    for (const row of message.downloads || []) {
      nextRows.set(row.id, row);
      nextOrder.push(row.id);
    }
    const nextRest = {};
    for (const [key, value] of Object.entries(message)) {
      if (key === 'type' || key === 'sync' || key === 'downloads') continue;
      nextRest[key] = value;
    }
    rows = nextRows;
    order = nextOrder;
    rest = nextRest;
    haveFull = true;
    failures = 0;
    gotFull = true;
    const wasConnected = connected;
    connected = true;
    if (!wasConnected) notify('onState', true);
    const data = emit({ full: true, ids: order.slice(), structure: true });
    if (typeof message.sync === 'number') {
      const job = pending.get(message.sync);
      if (job) {
        pending.delete(message.sync);
        clearTimeout(job.timer);
        job.resolve(data);
      }
    }
  }

  function applyChanges(message) {
    if (!haveFull) return;
    const ids = new Set();
    let structure = false;
    if (Array.isArray(message.set)) {
      for (const entry of message.set) {
        const id = entry.id;
        ids.add(id);
        const old = rows.get(id) || {};
        const row = { ...old };
        for (const [key, value] of Object.entries(entry)) {
          if (key === 'id') continue;
          if (key !== 'downloaded' && key !== 'speed' && key !== 'size') structure = true;
          if (value === null) delete row[key];
          else row[key] = value;
        }
        rows.set(id, row);
      }
    }
    if (Array.isArray(message.new)) {
      for (const row of message.new) {
        rows.set(row.id, row);
        ids.add(row.id);
        if (!order.includes(row.id)) order.push(row.id);
        structure = true;
      }
    }
    if (Array.isArray(message.gone)) {
      for (const id of message.gone) {
        rows.delete(id);
        ids.add(id);
        order = order.filter((value) => value !== id);
        structure = true;
      }
    }
    if (Array.isArray(message.order)) {
      order = message.order.slice();
      structure = true;
    }
    const seen = new Set();
    const nextOrder = [];
    for (const id of order) {
      if (rows.has(id) && !seen.has(id)) {
        seen.add(id);
        nextOrder.push(id);
      }
    }
    for (const id of rows.keys()) {
      if (!seen.has(id)) nextOrder.push(id);
    }
    order = nextOrder;
    if (message.rest && typeof message.rest === 'object') {
      for (const [key, value] of Object.entries(message.rest)) {
        if (key === 'queues' || key === 'categories') structure = true;
        if (value === null) delete rest[key];
        else rest[key] = value;
      }
    }
    emit({ full: false, ids: [...ids], structure });
  }

  function handleMessage(message) {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'full') applyFull(message);
    else if (message.type === 'changes') applyChanges(message);
    else if (message.type === 'details') notify('onDetails', message.id, message.details, message.error);
  }

  function dropSocket() {
    const ws = socket;
    socket = null;
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
    try { ws.close(); } catch { /* Already closed. */ }
  }

  function scheduleReconnect() {
    if (!active || reconnectTimer) return;
    let delay;
    if (!gotFull && failures >= 3) delay = 60000;
    else delay = [1000, 2000, 4000, 8000, 15000][Math.min(Math.max(failures, 1) - 1, 4)];
    delay = Math.round(delay * (1 + Math.random() * 0.2));
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (active) connect();
    }, delay);
  }

  function handleClose(code) {
    rejectPending();
    const wasConnected = connected;
    connected = false;
    if (wasConnected) notify('onState', false);
    if (!active) return;
    if (code === 4401) {
      active = false;
      if (watchdogTimer) {
        clearInterval(watchdogTimer);
        watchdogTimer = null;
      }
      notify('onSignedOut');
      return;
    }
    failures++;
    scheduleReconnect();
  }

  function connect() {
    if (!active || (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING))) return;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    const url = new URL('api/v1/live', document.baseURI);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws;
    try {
      ws = new WebSocket(url.href);
    } catch {
      failures++;
      scheduleReconnect();
      return;
    }
    socket = ws;
    lastMessage = Date.now();
    ws.onopen = () => {
      if (socket !== ws) return;
      lastMessage = Date.now();
      ws.send(JSON.stringify({ type: 'visible', value: document.visibilityState === 'visible' }));
      if (watchId !== null) ws.send(JSON.stringify({ type: 'watch', id: watchId }));
    };
    ws.onmessage = (event) => {
      if (socket !== ws) return;
      lastMessage = Date.now();
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      handleMessage(message);
    };
    ws.onclose = (event) => {
      if (socket !== ws) return;
      socket = null;
      handleClose(event.code);
    };
    ws.onerror = () => { /* onclose follows. */ };
  }

  function start(options = {}) {
    active = false;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (watchdogTimer) {
      clearInterval(watchdogTimer);
      watchdogTimer = null;
    }
    dropSocket();
    rejectPending();
    handlers = options;
    active = true;
    connected = false;
    failures = 0;
    gotFull = false;
    watchId = null;
    syncCounter = 0;
    rows = new Map();
    order = [];
    rest = {};
    haveFull = false;
    lastMessage = Date.now();
    watchdogTimer = setInterval(() => {
      if (!active || !socket || socket.readyState !== WebSocket.OPEN) return;
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastMessage <= 25000) return;
      dropSocket();
      handleClose(1006);
    }, 1000);
    connect();
  }

  function stop() {
    active = false;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (watchdogTimer) {
      clearInterval(watchdogTimer);
      watchdogTimer = null;
    }
    dropSocket();
    rejectPending();
    connected = false;
    handlers = null;
  }

  function watch(idOrNull) {
    watchId = idOrNull ?? null;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'watch', id: watchId }));
    }
  }

  function sync() {
    return new Promise((resolve, reject) => {
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        reject(new Error('not connected'));
        return;
      }
      const n = ++syncCounter;
      const timer = setTimeout(() => {
        if (pending.has(n)) {
          pending.delete(n);
          reject(new Error('sync timeout'));
        }
      }, 15000);
      pending.set(n, { resolve, reject, timer });
      try {
        socket.send(JSON.stringify({ type: 'sync', n }));
      } catch (error) {
        clearTimeout(timer);
        pending.delete(n);
        reject(error);
      }
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (!active) return;
    const visible = document.visibilityState === 'visible';
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'visible', value: visible }));
      return;
    }
    if (visible && (!socket || socket.readyState === WebSocket.CLOSED)) {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      connect();
    }
  });

  return {
    start,
    stop,
    watch,
    sync,
    get connected() { return connected; },
  };
})();
