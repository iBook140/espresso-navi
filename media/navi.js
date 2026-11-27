// @ts-check
(function () {
  // @ts-ignore
  const vscode = acquireVsCodeApi();
  const treeEl = /** @type {HTMLElement} */ (document.getElementById('tree'));
  const rowsEl = /** @type {HTMLElement} */ (document.getElementById('rows'));
  const lineEl = /** @type {HTMLElement} */ (document.getElementById('drop-line'));
  const msgEl = /** @type {HTMLElement} */ (document.getElementById('msg'));
  const INDENT = 12;
  const DRAG_MIME = 'application/x-espresso-navi';

  /** Aufklapp-Zustand je Datei: exp[file][id] = true/false */
  const state = vscode.getState() || { exp: {} };
  let data = { nodes: [], file: '', version: -1, expandDepth: 2, message: '' };
  /** @type {Map<string, any>} */
  let byId = new Map();
  /** @type {any[]} */
  let visible = [];
  /** @type {Set<string>} */
  let selected = new Set();
  /** @type {string|null} */
  let anchor = null;
  /** @type {string|null} */
  let focusId = null;
  /** @type {string[]|null} */
  let dragIds = null;
  /** @type {{id: string, pos: string}|null} */
  let dropTarget = null;
  let expandTimer = 0;
  let expandTimerId = '';

  /* ---------------- Hilfsfunktionen ---------------- */

  const el = (tag, cls) => {
    const e = document.createElement(tag);
    e.className = cls;
    return e;
  };

  /** Dokumentreihenfolge über Indexpfade ("0.3.1") */
  const cmpId = (a, b) => {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < Math.min(pa.length, pb.length); i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
    return pa.length - pb.length;
  };
  const isSelfOrDesc = (id, of) => id === of || id.startsWith(of + '.');
  const ancestorsOf = (id) => {
    const parts = id.split('.');
    const out = [];
    for (let i = 1; i < parts.length; i++) out.push(parts.slice(0, i).join('.'));
    return out;
  };

  function index(nodes, parent) {
    for (const n of nodes) {
      n.parent = parent;
      byId.set(n.id, n);
      index(n.kids, n);
    }
  }

  const expMap = () => state.exp[data.file] || (state.exp[data.file] = {});
  const isExpanded = (n) => {
    const v = expMap()[n.id];
    return v === undefined ? n.depth < data.expandDepth : v;
  };
  const setExpanded = (n, v) => {
    expMap()[n.id] = v;
    vscode.setState(state);
  };

  function flatten() {
    visible = [];
    const walk = (ns) => {
      for (const n of ns) {
        visible.push(n);
        if (n.kids.length && isExpanded(n)) walk(n.kids);
      }
    };
    walk(data.nodes);
  }

  const rowEl = (id) => /** @type {HTMLElement|null} */ (rowsEl.querySelector(`.row[data-id="${id}"]`));

  /* ---------------- Rendering ---------------- */

  function rowFor(n) {
    const row = el('div', 'row');
    if (selected.has(n.id)) row.classList.add('selected');
    if (focusId === n.id) row.classList.add('focused');
    if (dragIds && dragIds.includes(n.id)) row.classList.add('dragging');
    row.dataset.id = n.id;
    row.draggable = true;
    row.setAttribute('role', 'treeitem');
    row.style.paddingLeft = 4 + n.depth * INDENT + 'px';
    row.dataset.vscodeContext = JSON.stringify({ webviewSection: 'node', nodeId: n.id, preventDefaultContextMenuItems: true });
    row.title = `${n.name}\nZeile ${n.line}–${n.endLine} (${n.endLine - n.line + 1} Zeilen)`;

    for (let d = 0; d < n.depth; d++) {
      const g = el('span', 'guide');
      g.style.left = 4 + d * INDENT + 8 + 'px';
      row.appendChild(g);
    }
    const tw = el('span', 'twistie codicon' + (n.kids.length ? (isExpanded(n) ? ' codicon-chevron-down' : ' codicon-chevron-right') : ''));
    const ic = el('span', 'icon codicon codicon-' + n.codicon);
    if (n.color) ic.style.color = n.color;
    const lb = el('span', 'label');
    lb.textContent = n.name;
    row.append(tw, ic, lb);
    if (n.detail) {
      const d = el('span', 'detail');
      d.textContent = n.detail;
      row.appendChild(d);
    }
    const act = el('span', 'actions');
    const b = el('span', 'action codicon codicon-fold');
    b.dataset.action = 'espressoNavi.toggleFold';
    b.title = 'Im Editor auf-/zuklappen';
    act.appendChild(b);
    row.appendChild(act);
    return row;
  }

  function render() {
    flatten();
    const frag = document.createDocumentFragment();
    for (const n of visible) frag.appendChild(rowFor(n));
    rowsEl.replaceChildren(frag);
    msgEl.textContent = data.message || '';
  }

  function updateClasses() {
    for (const r of /** @type {HTMLElement[]} */ (Array.from(rowsEl.children))) {
      r.classList.toggle('selected', selected.has(r.dataset.id || ''));
      r.classList.toggle('focused', r.dataset.id === focusId);
    }
  }

  function scrollToFocus() {
    if (!focusId) return;
    const r = rowEl(focusId);
    if (r) r.scrollIntoView({ block: 'nearest' });
  }

  /* ---------------- Auswahl ---------------- */

  function setSelection(ids, primary, opts = {}) {
    selected = new Set(ids);
    focusId = primary;
    if (!opts.keepAnchor) anchor = primary;
    updateClasses();
    scrollToFocus();
    const ordered = [...selected].sort(cmpId);
    vscode.postMessage({ type: 'select', ids: ordered, primary, focusEditor: !!opts.focusEditor });
  }

  function toggle(n, value) {
    if (!n || !n.kids.length) return;
    setExpanded(n, value === undefined ? !isExpanded(n) : value);
    render();
  }

  rowsEl.addEventListener('click', (e) => {
    const t = /** @type {HTMLElement} */ (e.target);
    const row = /** @type {HTMLElement|null} */ (t.closest('.row'));
    if (!row) return;
    const id = row.dataset.id || '';
    const n = byId.get(id);
    if (t.classList.contains('twistie')) return toggle(n);
    if (t.dataset.action) {
      vscode.postMessage({ type: 'command', command: t.dataset.action, id });
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      const s = new Set(selected);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      setSelection([...s], id);
    } else if (e.shiftKey && anchor && byId.has(anchor)) {
      const a = visible.findIndex((x) => x.id === anchor);
      const b = visible.findIndex((x) => x.id === id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      setSelection(visible.slice(lo, hi + 1).map((x) => x.id), id, { keepAnchor: true });
    } else {
      setSelection([id], id, { focusEditor: true });
    }
  });

  rowsEl.addEventListener('dblclick', (e) => {
    const t = /** @type {HTMLElement} */ (e.target);
    const row = /** @type {HTMLElement|null} */ (t.closest('.row'));
    if (row && !t.classList.contains('twistie') && !t.dataset.action) toggle(byId.get(row.dataset.id));
  });

  rowsEl.addEventListener('contextmenu', (e) => {
    const row = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('.row'));
    if (!row) return;
    const id = row.dataset.id || '';
    if (!selected.has(id)) setSelection([id], id);
  });

  /* ---------------- Tastatur ---------------- */

  treeEl.addEventListener('keydown', (e) => {
    if (!visible.length) return;
    let idx = visible.findIndex((x) => x.id === focusId);
    const cur = visible[idx];
    const go = (n, extend) => {
      if (!n) return;
      if (extend && anchor) {
        const a = visible.findIndex((x) => x.id === anchor);
        const b = visible.indexOf(n);
        const [lo, hi] = a < b ? [a, b] : [b, a];
        setSelection(visible.slice(lo, hi + 1).map((x) => x.id), n.id, { keepAnchor: true });
      } else setSelection([n.id], n.id);
    };
    switch (e.key) {
      case 'ArrowDown':
        go(visible[Math.min(idx + 1, visible.length - 1)] || visible[0], e.shiftKey);
        break;
      case 'ArrowUp':
        go(visible[Math.max(idx - 1, 0)] || visible[0], e.shiftKey);
        break;
      case 'Home':
        go(visible[0], e.shiftKey);
        break;
      case 'End':
        go(visible[visible.length - 1], e.shiftKey);
        break;
      case 'ArrowRight':
        if (!cur) break;
        if (cur.kids.length && !isExpanded(cur)) toggle(cur, true);
        else if (cur.kids.length) go(cur.kids[0], false);
        break;
      case 'ArrowLeft':
        if (!cur) break;
        if (cur.kids.length && isExpanded(cur)) toggle(cur, false);
        else if (cur.parent) go(cur.parent, false);
        break;
      case 'Enter':
        if (cur) setSelection([...selected], cur.id, { focusEditor: true });
        break;
      case ' ':
        if (cur) vscode.postMessage({ type: 'command', command: 'espressoNavi.toggleFold', id: cur.id });
        break;
      case 'a':
        if (!(e.metaKey || e.ctrlKey)) return;
        setSelection(visible.map((x) => x.id), cur ? cur.id : visible[0].id);
        break;
      default:
        return;
    }
    e.preventDefault();
  });

  /* ---------------- Drag & Drop ---------------- */

  function markDragging(on) {
    for (const r of /** @type {HTMLElement[]} */ (Array.from(rowsEl.children))) {
      r.classList.toggle('dragging', !!(on && dragIds && dragIds.includes(r.dataset.id || '')));
    }
  }

  function hideDrop() {
    lineEl.style.display = 'none';
    rowsEl.querySelectorAll('.drop-inside').forEach((r) => r.classList.remove('drop-inside'));
    dropTarget = null;
    clearTimeout(expandTimer);
    expandTimerId = '';
  }

  function endDrag() {
    hideDrop();
    dragIds = null;
    markDragging(false);
  }

  const lastVisibleDesc = (n) => {
    while (n.kids.length && isExpanded(n)) n = n.kids[n.kids.length - 1];
    return n;
  };

  /** Ziel und Position (davor / danach / hinein) aus der Mausposition bestimmen. */
  function computeDrop(e) {
    if (!dragIds) return null;
    const row = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest && /** @type {HTMLElement} */ (e.target).closest('.row'));
    let n;
    let pos;
    if (!row) {
      // Leerer Bereich unterhalb → hinter das letzte Element der obersten Ebene
      if (!data.nodes.length) return null;
      n = data.nodes[data.nodes.length - 1];
      pos = 'after';
    } else {
      n = byId.get(row.dataset.id);
      const r = row.getBoundingClientRect();
      const rel = (e.clientY - r.top) / r.height;
      if (n.inner) pos = rel < 0.25 ? 'before' : rel > 0.75 ? 'after' : 'inside';
      else pos = rel < 0.5 ? 'before' : 'after';
      // "Danach" bei aufgeklapptem Element = vor sein erstes Kind
      if (pos === 'after' && n.kids.length && isExpanded(n)) {
        n = n.kids[0];
        pos = 'before';
      }
    }
    if (dragIds.some((d) => isSelfOrDesc(n.id, d))) return null;
    return { n, pos };
  }

  function showDrop(t) {
    const { n, pos } = t;
    if (dropTarget && dropTarget.id === n.id && dropTarget.pos === pos) return;
    rowsEl.querySelectorAll('.drop-inside').forEach((r) => r.classList.remove('drop-inside'));
    dropTarget = { id: n.id, pos };

    if (pos === 'inside') {
      lineEl.style.display = 'none';
      const r = rowEl(n.id);
      if (r) r.classList.add('drop-inside');
      // Zugeklapptes Element nach kurzer Zeit automatisch aufklappen
      if (n.kids.length && !isExpanded(n) && expandTimerId !== n.id) {
        clearTimeout(expandTimer);
        expandTimerId = n.id;
        expandTimer = setTimeout(() => {
          toggle(n, true);
          markDragging(true);
          dropTarget = null;
        }, 700);
      }
      return;
    }
    clearTimeout(expandTimer);
    expandTimerId = '';
    const ref = rowEl(pos === 'before' ? n.id : lastVisibleDesc(n).id);
    if (!ref) return;
    const top = pos === 'before' ? ref.offsetTop : ref.offsetTop + ref.offsetHeight;
    lineEl.style.top = top + 'px';
    lineEl.style.left = 4 + n.depth * INDENT + 22 + 'px';
    lineEl.style.display = 'block';
  }

  function autoScroll(y) {
    const m = 28;
    if (y < m) window.scrollBy(0, -12);
    else if (y > window.innerHeight - m) window.scrollBy(0, 12);
  }

  rowsEl.addEventListener('dragstart', (e) => {
    const row = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('.row'));
    if (!row || !e.dataTransfer) return;
    const id = row.dataset.id || '';
    if (!selected.has(id)) setSelection([id], id);
    const all = [...selected];
    dragIds = all.filter((x) => !all.some((o) => o !== x && x.startsWith(o + '.'))).sort(cmpId);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(DRAG_MIME, dragIds.join(','));
    if (dragIds.length > 1) {
      const g = el('div', 'drag-ghost');
      g.textContent = dragIds.length + ' Elemente';
      document.body.appendChild(g);
      e.dataTransfer.setDragImage(g, -10, -10);
      setTimeout(() => g.remove());
    }
    requestAnimationFrame(() => markDragging(true));
  });

  treeEl.addEventListener('dragover', (e) => {
    if (!dragIds || !e.dataTransfer) return;
    autoScroll(e.clientY);
    const t = computeDrop(e);
    if (!t) {
      hideDrop();
      e.dataTransfer.dropEffect = 'none';
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    showDrop(t);
  });

  treeEl.addEventListener('dragleave', (e) => {
    const to = /** @type {Node|null} */ (e.relatedTarget);
    if (!to || !treeEl.contains(to)) hideDrop();
  });

  treeEl.addEventListener('drop', (e) => {
    e.preventDefault();
    const t = dropTarget;
    const ids = dragIds;
    endDrag();
    if (!t || !ids) return;
    vscode.postMessage({ type: 'drop', ids, target: t.id, pos: t.pos, version: data.version });
  });

  document.addEventListener('dragend', endDrag);
  document.addEventListener('mousedown', () => {
    if (dragIds) endDrag();
  });

  /* ---------------- Nachrichten von der Erweiterung ---------------- */

  window.addEventListener('message', (ev) => {
    const m = ev.data;
    if (m.type === 'tree') {
      if (m.file !== data.file) {
        selected = new Set();
        focusId = anchor = null;
      }
      data = m;
      byId = new Map();
      index(data.nodes, null);
      selected = new Set([...selected].filter((id) => byId.has(id)));
      if (focusId && !byId.has(focusId)) focusId = null;
      render();
    } else if (m.type === 'select') {
      if (dragIds) return;
      const ids = m.ids.filter((id) => byId.has(id));
      selected = new Set(ids);
      focusId = ids[0] || null;
      anchor = focusId;
      if (m.reveal) {
        let changed = false;
        for (const id of ids) {
          for (const a of ancestorsOf(id)) {
            const n = byId.get(a);
            if (n && !isExpanded(n)) {
              expMap()[a] = true;
              changed = true;
            }
          }
        }
        if (changed) vscode.setState(state);
        render();
      } else updateClasses();
      scrollToFocus();
    } else if (m.type === 'expandAll' || m.type === 'collapseAll') {
      const v = m.type === 'expandAll';
      for (const n of byId.values()) if (n.kids.length) expMap()[n.id] = v;
      vscode.setState(state);
      render();
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
