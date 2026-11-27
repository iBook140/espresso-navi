import * as vscode from 'vscode';
import { NaviNode, hasInner } from './model';

export const indentOf = (doc: vscode.TextDocument, line: number) => /^\s*/.exec(doc.lineAt(line).text)![0];

/** Steht der Bereich allein auf seinen Zeilen? */
export const standsAlone = (doc: vscode.TextDocument, r: vscode.Range) =>
  !doc.lineAt(r.start.line).text.slice(0, r.start.character).trim() &&
  !doc.lineAt(r.end.line).text.slice(r.end.character).trim();

function reindent(text: string, from: string, to: string): string {
  if (from === to) return text;
  return text
    .split('\n')
    .map((l) => (l.length && l.startsWith(from) ? to + l.slice(from.length) : l))
    .join('\n');
}

export async function moveNodes(doc: vscode.TextDocument, nodes: NaviNode[], target: NaviNode, pos: 'before' | 'after' | 'inside') {
  const text = doc.getText();
  const off = (p: vscode.Position) => doc.offsetAt(p);

  // Einfügepunkt bestimmen
  let ins: number;
  let lineMode: boolean; // ganze Zeilen einfügen?
  let indent = '';
  if (pos === 'inside' && hasInner(doc, target)) {
    const innerEnd = target.innerRange.end;
    const closeLine = doc.lineAt(innerEnd.line);
    lineMode = !closeLine.text.slice(0, innerEnd.character).trim() && innerEnd.line > target.range.start.line;
    ins = lineMode ? off(closeLine.range.start) : off(innerEnd);
    const ed = vscode.window.visibleTextEditors.find((e) => e.document === doc);
    const unit = ed && ed.options.insertSpaces ? ' '.repeat(Number(ed.options.tabSize) || 4) : '\t';
    const child = target.children.find((c) => standsAlone(doc, c.range));
    indent = child ? indentOf(doc, child.range.start.line) : indentOf(doc, target.range.start.line) + unit;
  } else {
    if (pos === 'inside') pos = 'after'; // Element ohne Inhalt → dahinter
    lineMode = standsAlone(doc, target.range);
    indent = indentOf(doc, target.range.start.line);
    if (pos === 'before') ins = lineMode ? off(doc.lineAt(target.range.start.line).range.start) : off(target.range.start);
    else ins = lineMode ? off(doc.lineAt(target.range.end.line).rangeIncludingLineBreak.end) : off(target.range.end);
  }

  // Zu verschiebende Stücke
  const dels: [number, number][] = [];
  const pieces: [number, number][] = []; // Lage der Stücke im eingefügten Text
  let moved = '';
  for (const n of nodes) {
    const alone = standsAlone(doc, n.range);
    const r = alone
      ? new vscode.Range(doc.lineAt(n.range.start.line).range.start, doc.lineAt(n.range.end.line).rangeIncludingLineBreak.end)
      : n.range;
    const s = off(r.start);
    const e = off(r.end);
    if (ins > s && ins < e) return; // Ziel liegt im verschobenen Bereich
    dels.push([s, e]);
    let piece = doc.getText(n.range);
    if (lineMode) {
      const from = alone ? indentOf(doc, n.range.start.line) : '';
      piece = indent + reindent(piece, from, indent).replace(/^\s*/, '') + '\n';
    }
    pieces.push([moved.length, moved.length + piece.length]);
    moved += piece;
  }
  let shift = 0;
  if (lineMode && ins === text.length && text.length && !text.endsWith('\n')) {
    moved = '\n' + moved.replace(/\n$/, '');
    shift = 1;
  }

  // Ein einziger Replace über den betroffenen Bereich → ein Undo-Schritt
  const spanStart = Math.min(ins, dels[0][0]);
  const spanEnd = Math.max(ins, dels[dels.length - 1][1]);
  let out = '';
  let cur = spanStart;
  let inserted = false;
  let newIns = 0;
  for (const [s, e] of dels) {
    if (!inserted && ins <= s) {
      out += text.slice(cur, ins);
      newIns = spanStart + out.length;
      out += moved;
      cur = ins;
      inserted = true;
    }
    out += text.slice(cur, s);
    cur = e;
  }
  if (!inserted) {
    out += text.slice(cur, ins);
    newIns = spanStart + out.length;
    out += moved;
    cur = ins;
  }
  out += text.slice(cur, spanEnd);

  const edit = new vscode.WorkspaceEdit();
  edit.replace(doc.uri, new vscode.Range(doc.positionAt(spanStart), doc.positionAt(spanEnd)), out);
  if (!(await vscode.workspace.applyEdit(edit))) return;

  // Verschobene Elemente einzeln auswählen
  const ed = vscode.window.visibleTextEditors.find((e) => e.document === doc);
  if (ed) {
    ed.selections = pieces.map(([ps, pe]) => {
      const piece = moved.slice(ps + shift, pe + shift);
      const lead = piece.length - piece.replace(/^\s+/, '').length;
      const trail = piece.length - piece.replace(/\s+$/, '').length;
      return new vscode.Selection(
        doc.positionAt(newIns + shift + ps + lead),
        doc.positionAt(newIns + shift + pe - trail),
      );
    });
    const a = ed.selections[0].start;
    ed.revealRange(new vscode.Range(a, a), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }
}
