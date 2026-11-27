import * as vscode from 'vscode';
import { parseCode, parseCss, parseMarkup, ParseResult, RawNode } from './parsers';

export const MARKUP_LANGS = new Set(['html', 'xml', 'xsl', 'svg', 'xhtml', 'vue', 'blade', 'twig']);
const CSS_LANGS = new Set(['css', 'scss', 'less', 'sass']);
export const FOLD_LANGS = ['php', 'xml', 'xsl', 'svg'];

export const cfg = () => vscode.workspace.getConfiguration('espressoNavi');

/* ------------------------------------------------------------------ */
/* Datenmodell                                                         */
/* ------------------------------------------------------------------ */

export class NaviNode {
  parent?: NaviNode;
  children: NaviNode[] = [];
  constructor(
    public readonly id: string,
    public readonly name: string,
    public readonly detail: string | undefined,
    public readonly icon: string,
    public readonly range: vscode.Range,
    public readonly selectionRange: vscode.Range,
    public readonly innerRange: vscode.Range,
    public readonly depth: number,
  ) {}
}

export function builtinParse(doc: vscode.TextDocument): ParseResult {
  const text = doc.getText();
  const lang = doc.languageId;
  if (lang === 'php') return parseMarkup(text, { html: true, php: true });
  if (lang === 'html' || lang === 'vue' || lang === 'xhtml' || lang === 'blade' || lang === 'twig') {
    return parseMarkup(text, { html: true, php: false });
  }
  if (MARKUP_LANGS.has(lang)) return parseMarkup(text, { html: false, php: false });
  if (CSS_LANGS.has(lang)) return parseCss(text, 0, text.length);
  return parseCode(text, 0, text.length, 'js');
}

/** Innenbereich (ohne Start-/End-Tag bzw. Klammern) für Provider-Symbole schätzen. */
function guessInner(text: string, start: number, end: number): [number, number] {
  const t = text.slice(start, end);
  if (t.startsWith('<') && !t.endsWith('/>')) {
    let q: string | null = null;
    for (let k = 1; k < t.length; k++) {
      const c = t[k];
      if (q) { if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (c === '>') {
        const close = t.lastIndexOf('</');
        return close > k ? [start + k + 1, start + close] : [start + k + 1, end];
      }
    }
  }
  const ob = t.indexOf('{');
  const cb = t.lastIndexOf('}');
  if (ob >= 0 && cb > ob) return [start + ob + 1, start + cb];
  return [start, end];
}

const KIND_ICON: Record<number, string> = {
  [vscode.SymbolKind.File]: 'symbol-file',
  [vscode.SymbolKind.Module]: 'symbol-module',
  [vscode.SymbolKind.Namespace]: 'symbol-namespace',
  [vscode.SymbolKind.Package]: 'symbol-package',
  [vscode.SymbolKind.Class]: 'symbol-class',
  [vscode.SymbolKind.Method]: 'symbol-method',
  [vscode.SymbolKind.Property]: 'symbol-property',
  [vscode.SymbolKind.Field]: 'symbol-field',
  [vscode.SymbolKind.Constructor]: 'symbol-constructor',
  [vscode.SymbolKind.Enum]: 'symbol-enum',
  [vscode.SymbolKind.Interface]: 'symbol-interface',
  [vscode.SymbolKind.Function]: 'symbol-function',
  [vscode.SymbolKind.Variable]: 'symbol-variable',
  [vscode.SymbolKind.Constant]: 'symbol-constant',
  [vscode.SymbolKind.String]: 'symbol-string',
  [vscode.SymbolKind.Number]: 'symbol-number',
  [vscode.SymbolKind.Boolean]: 'symbol-boolean',
  [vscode.SymbolKind.Array]: 'symbol-array',
  [vscode.SymbolKind.Object]: 'symbol-object',
  [vscode.SymbolKind.Key]: 'symbol-key',
  [vscode.SymbolKind.Null]: 'symbol-null',
  [vscode.SymbolKind.EnumMember]: 'symbol-enum-member',
  [vscode.SymbolKind.Struct]: 'symbol-struct',
  [vscode.SymbolKind.Event]: 'symbol-event',
  [vscode.SymbolKind.Operator]: 'symbol-operator',
  [vscode.SymbolKind.TypeParameter]: 'symbol-type-parameter',
};

/* ------------------------------------------------------------------ */
/* Icons pro HTML-Tag                                                  */
/* ------------------------------------------------------------------ */

type TagGroup = 'container' | 'text' | 'list' | 'table' | 'interactive' | 'media' | 'meta';

const GROUP_COLOR: Record<TagGroup, string> = {
  container: 'charts.blue',
  text: 'charts.green',
  list: 'charts.orange',
  table: 'charts.orange',
  interactive: 'charts.yellow',
  media: 'charts.purple',
  meta: 'descriptionForeground',
};

const TAG_ICONS: Record<string, [string, TagGroup]> = {
  // Container / Layout
  html: ['browser', 'container'], body: ['browser', 'container'], head: ['gear', 'meta'],
  div: ['symbol-structure', 'container'], section: ['layout-centered', 'container'],
  article: ['note', 'container'], main: ['layout', 'container'],
  header: ['layout-menubar', 'container'], footer: ['layout-statusbar', 'container'],
  nav: ['menu', 'container'], aside: ['layout-sidebar-right', 'container'],
  form: ['checklist', 'container'], fieldset: ['checklist', 'container'],
  figure: ['file-media', 'container'], template: ['file-code', 'container'],
  details: ['chevron-right', 'container'], dialog: ['window', 'container'],
  // Text
  p: ['whitespace', 'text'], span: ['symbol-text', 'text'],
  h1: ['text-size', 'text'], h2: ['text-size', 'text'], h3: ['text-size', 'text'],
  h4: ['text-size', 'text'], h5: ['text-size', 'text'], h6: ['text-size', 'text'],
  strong: ['bold', 'text'], b: ['bold', 'text'], em: ['italic', 'text'], i: ['italic', 'text'],
  blockquote: ['quote', 'text'], q: ['quote', 'text'], code: ['code', 'text'], pre: ['code', 'text'],
  small: ['symbol-text', 'text'], label: ['tag', 'text'], figcaption: ['symbol-text', 'text'],
  summary: ['symbol-text', 'text'], br: ['symbol-ruler', 'text'], hr: ['symbol-ruler', 'text'],
  // Listen
  ul: ['list-unordered', 'list'], ol: ['list-ordered', 'list'], dl: ['list-flat', 'list'],
  li: ['circle-filled', 'list'], dt: ['circle-filled', 'list'], dd: ['circle-filled', 'list'],
  // Tabellen
  table: ['table', 'table'], thead: ['symbol-array', 'table'], tbody: ['symbol-array', 'table'],
  tfoot: ['symbol-array', 'table'], tr: ['symbol-array', 'table'],
  td: ['symbol-field', 'table'], th: ['symbol-field', 'table'], caption: ['symbol-text', 'table'],
  // Links & Formularelemente
  a: ['link', 'interactive'], button: ['record', 'interactive'],
  input: ['edit', 'interactive'], textarea: ['edit', 'interactive'],
  select: ['selection', 'interactive'], option: ['circle-filled', 'interactive'],
  // Medien
  img: ['file-media', 'media'], picture: ['file-media', 'media'],
  video: ['device-camera-video', 'media'], audio: ['unmute', 'media'],
  svg: ['symbol-color', 'media'], canvas: ['symbol-color', 'media'],
  iframe: ['window', 'media'], embed: ['window', 'media'], object: ['window', 'media'],
  source: ['symbol-misc', 'media'], track: ['symbol-misc', 'media'],
  // Meta
  script: ['file-code', 'meta'], style: ['symbol-color', 'meta'], link: ['link', 'meta'],
  meta: ['tag', 'meta'], title: ['text-size', 'meta'], base: ['tag', 'meta'], noscript: ['file-code', 'meta'],
};

/** Codicon + CSS-Farbe für die Webview */
export interface IconStyle {
  codicon: string;
  color?: string;
}

const cssVar = (themeColorId: string) => `var(--vscode-${themeColorId.replace(/\./g, '-')})`;

const SYMBOL_COLOR: Record<string, string> = { enum: 'enumerator', 'enum-member': 'enumeratorMember', 'type-parameter': 'typeParameter' };

export function iconStyle(icon: string): IconStyle {
  if (icon.startsWith('tag:')) {
    const tag = icon.slice(4).toLowerCase();
    const hit = TAG_ICONS[tag];
    // Custom Elements (z. B. <my-widget>) und Unbekanntes
    if (!hit) return { codicon: tag.includes('-') ? 'extensions' : 'code' };
    return { codicon: hit[0], color: cfg().get<boolean>('colorIcons', true) ? cssVar(GROUP_COLOR[hit[1]]) : undefined };
  }
  if (icon.startsWith('symbol-')) {
    const k = icon.slice(7);
    if (k === 'misc') return { codicon: icon };
    const name = SYMBOL_COLOR[k] ?? k.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());
    return { codicon: icon, color: `var(--vscode-symbolIcon-${name}Foreground)` };
  }
  return { codicon: icon };
}

async function providerParse(doc: vscode.TextDocument): Promise<RawNode[]> {
  let syms: (vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined;
  try {
    syms = await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', doc.uri);
  } catch {
    return [];
  }
  if (!syms || !syms.length) return [];
  const text = doc.getText();
  const isHtml = MARKUP_LANGS.has(doc.languageId) && !['xml', 'xsl', 'svg'].includes(doc.languageId);

  const toRaw = (name: string, detail: string | undefined, kind: vscode.SymbolKind, range: vscode.Range, sel: vscode.Range): RawNode => {
    const start = doc.offsetAt(range.start);
    const end = doc.offsetAt(range.end);
    const [innerStart, innerEnd] = guessInner(text, start, end);
    const tagMatch = isHtml && kind === vscode.SymbolKind.Field ? /^[A-Za-z][\w-]*/.exec(name) : null;
    return {
      name, detail: detail || undefined, icon: tagMatch ? 'tag:' + tagMatch[0] : (KIND_ICON[kind] ?? 'symbol-misc'),
      start, end, selStart: doc.offsetAt(sel.start), selEnd: doc.offsetAt(sel.end),
      innerStart, innerEnd, children: [],
    };
  };

  if ('children' in syms[0]) {
    const conv = (s: vscode.DocumentSymbol): RawNode => {
      const r = toRaw(s.name, s.detail, s.kind, s.range, s.selectionRange);
      r.children = (s.children ?? []).map(conv);
      return r;
    };
    return (syms as vscode.DocumentSymbol[]).map(conv);
  }

  // Flache SymbolInformation-Liste → Hierarchie über Enthaltensein bilden
  const flat = (syms as vscode.SymbolInformation[])
    .map((s) => toRaw(s.name, s.containerName, s.kind, s.location.range, s.location.range))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const roots: RawNode[] = [];
  const stack: RawNode[] = [];
  for (const n of flat) {
    while (stack.length && stack[stack.length - 1].end < n.end) stack.pop();
    (stack.length ? stack[stack.length - 1].children : roots).push(n);
    stack.push(n);
  }
  return roots;
}

/* ------------------------------------------------------------------ */
/* Modell: Baum des aktiven Dokuments                                  */
/* ------------------------------------------------------------------ */

export interface SerializedNode {
  id: string;
  name: string;
  detail?: string;
  codicon: string;
  color?: string;
  depth: number;
  line: number;
  endLine: number;
  inner: boolean;
  kids: SerializedNode[];
}

/** Hat das Element einen Inhaltsbereich, in den man etwas einfügen kann? */
export function hasInner(doc: vscode.TextDocument, n: NaviNode): boolean {
  return doc.offsetAt(n.innerRange.start) < doc.offsetAt(n.range.end) && !n.innerRange.isEqual(n.range);
}

export class NaviModel {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChange = this.emitter.event;

  roots: NaviNode[] = [];
  byId = new Map<string, NaviNode>();
  doc?: vscode.TextDocument;
  version = -1;
  private building?: Promise<void>;

  async rebuild(doc: vscode.TextDocument | undefined): Promise<void> {
    this.doc = doc;
    if (!doc) {
      this.roots = [];
      this.byId.clear();
      this.version = -1;
      this.emitter.fire();
      return;
    }
    const version = doc.version;
    const p = (async () => {
      const mode = cfg().get<string>('parser', 'auto');
      let raw: RawNode[] = [];
      const useBuiltin = mode === 'builtin' || (mode === 'auto' && doc.languageId === 'php');
      if (!useBuiltin) raw = await providerParse(doc);
      if (useBuiltin || (mode === 'auto' && raw.length === 0)) raw = builtinParse(doc).nodes;
      if (this.doc !== doc || doc.version !== version) return; // veraltet
      this.byId = new Map();
      this.roots = this.convert(doc, raw, undefined, 0, '');
      this.version = version;
      this.emitter.fire();
    })();
    this.building = p;
    await p;
  }

  /** Sicherstellen, dass der Baum zum Dokument passt. */
  async ensureFresh(doc: vscode.TextDocument): Promise<void> {
    if (this.doc !== doc || this.version !== doc.version) await this.rebuild(doc);
    else if (this.building) await this.building;
  }

  private convert(doc: vscode.TextDocument, raw: RawNode[], parent: NaviNode | undefined, depth: number, pid: string): NaviNode[] {
    const pos = (o: number) => doc.positionAt(o);
    return [...raw]
      .sort((a, b) => a.start - b.start)
      .map((r, idx) => {
        // IDs sind Indexpfade ("0.3.1") → Vorfahren/Nachfahren lassen sich am Präfix erkennen
        const id = pid ? `${pid}.${idx}` : String(idx);
        const node = new NaviNode(
          id, r.name, r.detail, r.icon,
          new vscode.Range(pos(r.start), pos(r.end)),
          new vscode.Range(pos(r.selStart), pos(r.selEnd)),
          new vscode.Range(pos(r.innerStart), pos(Math.max(r.innerStart, r.innerEnd))),
          depth,
        );
        node.parent = parent;
        this.byId.set(id, node);
        node.children = this.convert(doc, r.children, node, depth + 1, id);
        return node;
      });
  }

  serialize(nodes = this.roots): SerializedNode[] {
    const doc = this.doc!;
    return nodes.map((n) => {
      const ic = iconStyle(n.icon);
      return {
        id: n.id, name: n.name, detail: n.detail, codicon: ic.codicon, color: ic.color, depth: n.depth,
        line: n.range.start.line + 1, endLine: n.range.end.line + 1,
        inner: hasInner(doc, n), kids: this.serialize(n.children),
      };
    });
  }

  /** Tiefstes Element, das die Position / den Bereich enthält. */
  deepestAt(target: vscode.Position | vscode.Range, list = this.roots): NaviNode | undefined {
    for (const n of list) {
      if (n.range.contains(target)) return this.deepestAt(target, n.children) ?? n;
    }
    return undefined;
  }

  /** Element, dessen (Innen-)Bereich exakt der Auswahl entspricht. */
  exactAt(range: vscode.Range): NaviNode | undefined {
    for (let n = this.deepestAt(range); n; n = n.parent) {
      if (n.range.isEqual(range) || n.innerRange.isEqual(range)) return n;
    }
    return undefined;
  }

  /** Verschachtelte Knoten entfernen und nach Dokumentposition sortieren. */
  prune(nodes: NaviNode[]): NaviNode[] {
    const uniq = [...new Set(nodes)];
    return uniq
      .filter((n) => !uniq.some((o) => o !== n && o.range.contains(n.range)))
      .sort((a, b) => (a.range.start.isBefore(b.range.start) ? -1 : 1));
  }
}

/* ------------------------------------------------------------------ */
/* Faltbereiche für PHP / XML                                          */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Faltbereiche für PHP / XML                                          */
/* ------------------------------------------------------------------ */

export class NaviFoldingProvider implements vscode.FoldingRangeProvider {
  provideFoldingRanges(doc: vscode.TextDocument): vscode.FoldingRange[] {
    if (!cfg().get<boolean>('provideFoldingRanges', true)) return [];
    const { folds } = builtinParse(doc);
    const out: vscode.FoldingRange[] = [];
    const seen = new Set<string>();
    for (const [s, e] of folds) {
      const start = doc.positionAt(s).line;
      const endPos = doc.positionAt(e);
      let end = endPos.line;
      // Schließendes Tag / Klammer in eigener Zeile → sichtbar lassen
      if (!doc.lineAt(end).text.slice(0, endPos.character).trim()) end--;
      if (end <= start) continue;
      const key = `${start}:${end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(new vscode.FoldingRange(start, end));
    }
    return out;
  }
}
