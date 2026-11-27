/**
 * Eingebaute, leichtgewichtige Parser. Arbeiten rein mit Offsets im Text,
 * damit sie unabhängig von der VS-Code-API testbar sind.
 */

export interface RawNode {
  name: string;
  detail?: string;
  icon: string;
  start: number;
  end: number;
  selStart: number;
  selEnd: number;
  innerStart: number;
  innerEnd: number;
  children: RawNode[];
}

/** Ein Faltbereich: [Offset Anfang, Offset Inhaltsende] */
export type Fold = [number, number];

export interface ParseResult {
  nodes: RawNode[];
  folds: Fold[];
}

const VOID = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta',
  'param', 'source', 'track', 'wbr', 'keygen', 'command', 'basefont', 'frame', 'isindex',
]);

const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);

/** HTML-Tags, die ein offenes Geschwister implizit schließen (z. B. <li> ohne </li>). */
const AUTO_CLOSE: Record<string, string[]> = {
  li: ['li'], p: ['p'], option: ['option'], dt: ['dt', 'dd'], dd: ['dt', 'dd'],
  tr: ['tr', 'td', 'th'], td: ['td', 'th'], th: ['td', 'th'],
};

function mk(name: string, icon: string, start: number, end: number): RawNode {
  return { name, icon, start, end, selStart: start, selEnd: end, innerStart: start, innerEnd: end, children: [] };
}

function stripPhp(s: string): string {
  return s.replace(/<\?[\s\S]*?(\?>|$)/g, '…');
}

function truncate(s: string, max = 80): string {
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function buildTagLabel(tag: string, attrs: string, html: boolean): { name: string; detail?: string } {
  const clean = stripPhp(attrs);
  const re = /([^\s=\/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  const map: Record<string, string> = {};
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean))) {
    map[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  let name = tag;
  if (map.id) name += '#' + map.id.trim();
  if (map.class) {
    const cls = map.class.trim().split(/\s+/).filter(Boolean);
    if (cls.length) name += '.' + cls.join('.');
  }
  if (!html && !map.id) {
    const key = ['name', 'key', 'type'].find((k) => map[k]);
    if (key) name += `[${key}=${map[key]}]`;
  }
  const detailKey = ['name', 'href', 'src', 'action', 'for', 'type'].find((k) => map[k]);
  const detail = html && detailKey ? truncate(map[detailKey], 50) : undefined;
  return { name: truncate(name, 100), detail };
}

/* ------------------------------------------------------------------ */
/* HTML / XML / PHP-Templates                                          */
/* ------------------------------------------------------------------ */

export function parseMarkup(text: string, opts: { html: boolean; php: boolean }): ParseResult {
  const root = mk('root', '', 0, text.length);
  const stack: { node: RawNode; tag: string }[] = [];
  const folds: Fold[] = [];
  const top = () => (stack.length ? stack[stack.length - 1].node : root);
  const n = text.length;
  const openRe = /<([A-Za-z_][\w:.\-]*)/y;
  const closeRe = /<\/([A-Za-z_][\w:.\-]*)\s*>?/y;
  let i = 0;

  const closeImplicit = (node: RawNode, at: number) => {
    node.innerEnd = at;
    node.end = at;
  };

  while (i < n) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    i = lt;

    // PHP-Block
    if (opts.php && text.startsWith('<?', i) && !text.startsWith('<?xml', i)) {
      const close = text.indexOf('?>', i + 2);
      const codeStart = i + (text.startsWith('<?php', i) ? 5 : text.startsWith('<?=', i) ? 3 : 2);
      const codeEnd = close < 0 ? n : close;
      const r = parseCode(text, codeStart, codeEnd, 'php');
      top().children.push(...r.nodes);
      folds.push(...r.folds);
      i = close < 0 ? n : close + 2;
      continue;
    }
    if (text.startsWith('<!--', i)) {
      const e = text.indexOf('-->', i + 4);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', i)) {
      const e = text.indexOf(']]>', i + 9);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (text[i + 1] === '!' || text[i + 1] === '?') {
      const e = text.indexOf('>', i + 2);
      i = e < 0 ? n : e + 1;
      continue;
    }

    // Schließendes Tag
    if (text[i + 1] === '/') {
      closeRe.lastIndex = i;
      const m = closeRe.exec(text);
      if (!m) { i++; continue; }
      const tag = opts.html ? m[1].toLowerCase() : m[1];
      let closeEnd = i + m[0].length;
      if (!m[0].endsWith('>')) {
        const e = text.indexOf('>', closeEnd);
        closeEnd = e < 0 ? n : e + 1;
      }
      let idx = -1;
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].tag === tag) { idx = k; break; }
      }
      if (idx >= 0) {
        while (stack.length > idx + 1) closeImplicit(stack.pop()!.node, i);
        const node = stack.pop()!.node;
        node.innerEnd = i;
        node.end = closeEnd;
        folds.push([node.start, node.innerEnd]);
      }
      i = closeEnd;
      continue;
    }

    // Öffnendes Tag
    openRe.lastIndex = i;
    const m = openRe.exec(text);
    if (!m) { i++; continue; }
    const rawTag = m[1];
    const tag = opts.html ? rawTag.toLowerCase() : rawTag;
    let j = i + m[0].length;
    let quote: string | null = null;
    while (j < n) {
      if (opts.php && text.startsWith('<?', j)) {
        const e = text.indexOf('?>', j + 2);
        j = e < 0 ? n : e + 2;
        continue;
      }
      const c = text[j];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === '>') {
        break;
      }
      j++;
    }
    const tagEnd = Math.min(j + 1, n);
    const attrs = text.slice(i + m[0].length, j);
    const selfClose = text[j - 1] === '/';
    const { name, detail } = buildTagLabel(rawTag, attrs, opts.html);
    if (opts.html) {
      const closes = AUTO_CLOSE[tag];
      while (closes && stack.length && closes.includes(stack[stack.length - 1].tag)) {
        closeImplicit(stack.pop()!.node, i);
      }
    }
    const node = mk(name, opts.html ? 'tag:' + tag : 'symbol-property', i, tagEnd);
    node.detail = detail;
    node.selStart = i + 1;
    node.selEnd = i + 1 + rawTag.length;
    node.innerStart = node.innerEnd = tagEnd;
    top().children.push(node);
    i = tagEnd;

    if (selfClose || (opts.html && VOID.has(tag))) continue;

    if (opts.html && RAW_TEXT.has(tag)) {
      const re = new RegExp(`</${tag}\\s*>`, 'gi');
      re.lastIndex = tagEnd;
      const cm = re.exec(text);
      const closeStart = cm ? cm.index : n;
      const closeEnd = cm ? cm.index + cm[0].length : n;
      node.innerEnd = closeStart;
      node.end = closeEnd;
      let r: ParseResult | undefined;
      if (tag === 'style') r = parseCss(text, tagEnd, closeStart);
      else if (tag === 'script') r = parseCode(text, tagEnd, closeStart, 'js');
      if (r) {
        node.children = r.nodes;
        folds.push(...r.folds);
      }
      folds.push([node.start, node.innerEnd]);
      i = closeEnd;
      continue;
    }

    stack.push({ node, tag });
  }

  while (stack.length) closeImplicit(stack.pop()!.node, n);
  return { nodes: root.children, folds };
}

/* ------------------------------------------------------------------ */
/* PHP / JS – Funktionen, Klassen, Interfaces, Traits, Enums           */
/* ------------------------------------------------------------------ */

const DECL: Record<string, string> = {
  function: 'symbol-function',
  class: 'symbol-class',
  interface: 'symbol-interface',
  trait: 'symbol-struct',
  enum: 'symbol-enum',
};
const MODIFIERS = /(?:\b(?:public|private|protected|static|abstract|final|readonly|async|export|default)\s+)+$/;

export function parseCode(text: string, s: number, e: number, lang: 'php' | 'js'): ParseResult {
  const root = mk('root', '', s, e);
  const folds: Fold[] = [];
  const braces: { node: RawNode | null; open: number }[] = [];
  const wordRe = /[A-Za-z_$][\w$]*/y;
  let paren = 0;
  let pending: { node: RawNode; paren: number } | null = null;

  const container = (): RawNode => {
    for (let k = braces.length - 1; k >= 0; k--) if (braces[k].node) return braces[k].node!;
    return root;
  };

  let i = s;
  while (i < e) {
    const c = text[i];
    const c2 = text[i + 1];

    // Kommentare
    if ((c === '/' && c2 === '/') || (lang === 'php' && c === '#' && c2 !== '[')) {
      const nl = text.indexOf('\n', i);
      i = nl < 0 || nl > e ? e : nl + 1;
      continue;
    }
    if (c === '/' && c2 === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 || end > e ? e : end + 2;
      continue;
    }
    // Strings
    if (c === '"' || c === "'" || (lang === 'js' && c === '`')) {
      let k = i + 1;
      while (k < e && text[k] !== c) k += text[k] === '\\' ? 2 : 1;
      i = k + 1;
      continue;
    }
    // Heredoc / Nowdoc
    if (lang === 'php' && c === '<' && text.startsWith('<<<', i)) {
      const hm = /<<<[ \t]*(['"]?)(\w+)\1/y;
      hm.lastIndex = i;
      const r = hm.exec(text);
      if (r) {
        const endRe = new RegExp(`^[ \\t]*${r[2]}\\b`, 'gm');
        endRe.lastIndex = i + r[0].length;
        const em = endRe.exec(text);
        i = em && em.index < e ? em.index + em[0].length : e;
        continue;
      }
    }
    // Bezeichner
    if (/[A-Za-z_$]/.test(c)) {
      wordRe.lastIndex = i;
      const w = wordRe.exec(text)![0];
      const prev = text[i - 1] ?? '';
      const prev2 = text.slice(Math.max(s, i - 2), i);
      const isDecl =
        DECL[w] !== undefined &&
        !/[\w$\\]/.test(prev) &&
        prev !== '.' &&
        prev2 !== '->' &&
        prev2 !== '::';
      if (isDecl) {
        const after = i + w.length;
        const nm = /\s*&?\s*([A-Za-z_$][\w$]*)/y;
        nm.lastIndex = after;
        const nmm = nm.exec(text);
        const lineStart = text.lastIndexOf('\n', i - 1) + 1;
        const before = text.slice(Math.max(lineStart, s), i);
        const mod = MODIFIERS.exec(before);
        const start = mod ? i - mod[0].length : i;
        let name: string;
        let detail: string | undefined;
        const inClass = container().icon === 'symbol-class' || container().icon === 'symbol-struct' || container().icon === 'symbol-interface' || container().icon === 'symbol-enum';
        let icon = DECL[w];
        if (nmm && !(w === 'class' && /^(extends|implements)$/.test(nmm[1]))) {
          name = nmm[1];
          if (w === 'function') {
            icon = inClass ? 'symbol-method' : 'symbol-function';
            name += '()';
          }
          if (mod) detail = mod[0].trim();
        } else {
          // Anonyme Funktion / Klasse – Kontext der Zeile als Namen nutzen
          const ctx = before.replace(/[\s,(=:]+$/, '').trim();
          name = ctx ? `ƒ ${truncate(ctx, 60)}` : (w === 'class' ? 'class (anonym)' : 'ƒ (anonym)');
          icon = w === 'class' ? 'symbol-class' : 'symbol-function';
        }
        const node = mk(name, icon, start, e);
        node.detail = detail;
        node.selStart = nmm ? nmm.index + nmm[0].length - nmm[1].length : i;
        node.selEnd = nmm ? nmm.index + nmm[0].length : i + w.length;
        pending = { node, paren };
      }
      i += w.length;
      continue;
    }

    if (c === '(') paren++;
    else if (c === ')') paren = Math.max(0, paren - 1);
    else if (c === '{') {
      let node: RawNode | null = null;
      if (pending && pending.paren === paren) {
        node = pending.node;
        node.innerStart = i + 1;
        container().children.push(node);
        pending = null;
      }
      braces.push({ node, open: i });
    } else if (c === '}') {
      const b = braces.pop();
      if (b) {
        if (b.node) {
          b.node.innerEnd = i;
          b.node.end = i + 1;
          folds.push([b.node.start, i]);
        } else {
          folds.push([b.open, i]);
        }
      }
    } else if (c === ';' && pending && pending.paren === paren) {
      // abstrakte Methode / Interface-Signatur
      pending.node.end = pending.node.innerEnd = pending.node.innerStart = i + 1;
      container().children.push(pending.node);
      pending = null;
    }
    i++;
  }

  for (const b of braces) {
    if (b.node) b.node.innerEnd = b.node.end = e;
  }
  return { nodes: root.children, folds };
}

/* ------------------------------------------------------------------ */
/* CSS / SCSS / LESS                                                   */
/* ------------------------------------------------------------------ */

export function parseCss(text: string, s: number, e: number): ParseResult {
  const root = mk('root', '', s, e);
  const stack: RawNode[] = [];
  const folds: Fold[] = [];
  let seg = s;
  let i = s;

  const skipWsAndComments = (k: number): number => {
    for (;;) {
      while (k < e && /\s/.test(text[k])) k++;
      if (text.startsWith('/*', k)) {
        const c = text.indexOf('*/', k + 2);
        k = c < 0 ? e : c + 2;
        continue;
      }
      return k;
    }
  };

  while (i < e) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '*') {
      const c2 = text.indexOf('*/', i + 2);
      i = c2 < 0 || c2 > e ? e : c2 + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < e && text[k] !== c) k += text[k] === '\\' ? 2 : 1;
      i = k + 1;
      continue;
    }
    if (c === '{') {
      // SCSS-Interpolation #{…}
      if (text[i - 1] === '#') {
        const k = text.indexOf('}', i);
        i = k < 0 ? e : k + 1;
        continue;
      }
      const begin = skipWsAndComments(seg);
      const sel = text.slice(begin, i).replace(/\/\*[\s\S]*?\*\//g, '');
      const node = mk(truncate(sel, 100) || '{ }', sel.trim().startsWith('@') ? 'symbol-namespace' : 'symbol-class', begin, e);
      node.selEnd = i;
      node.innerStart = i + 1;
      (stack[stack.length - 1] ?? root).children.push(node);
      stack.push(node);
      seg = i + 1;
    } else if (c === '}') {
      const node = stack.pop();
      if (node) {
        node.innerEnd = i;
        node.end = i + 1;
        folds.push([node.start, i]);
      }
      seg = i + 1;
    } else if (c === ';') {
      seg = i + 1;
    }
    i++;
  }
  return { nodes: root.children, folds };
}
