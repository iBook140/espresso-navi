import * as vscode from 'vscode';
import { cfg, FOLD_LANGS, NaviFoldingProvider, NaviModel, NaviNode } from './model';
import { moveNodes, standsAlone } from './move';
import { NaviWebview, WebviewMessage } from './webview';

export { moveNodes };

const VIEW_IDS = ['espressoNavi.tree', 'espressoNavi.explorerTree'];

export function activate(ctx: vscode.ExtensionContext): void {
  const model = new NaviModel();
  const views: NaviWebview[] = [];
  /** Aktuelle Auswahl im Navigator (IDs) */
  let selection: string[] = [];
  /** Eigene Editor-Auswahl nicht sofort wieder zurückspiegeln */
  let ignoreFollowUntil = 0;

  const isRelevant = (ed?: vscode.TextEditor) =>
    !!ed && ['file', 'untitled', 'vscode-remote', 'vscode-userdata'].includes(ed.document.uri.scheme);

  /* ---------------- Hilfsfunktionen ---------------- */

  const editorFor = async (preserveFocus = true): Promise<vscode.TextEditor | undefined> => {
    const doc = model.doc;
    if (!doc) return undefined;
    const visible = vscode.window.visibleTextEditors.find((e) => e.document === doc);
    return vscode.window.showTextDocument(doc, { viewColumn: visible?.viewColumn, preserveFocus, preview: false });
  };

  const nodesOf = (ids: string[]) => ids.map((id) => model.byId.get(id)).filter((n): n is NaviNode => !!n);

  /**
   * Zielknoten eines Befehls: Kontextmenü/Inline-Button liefern { nodeId }.
   * Gehört der Knoten zur Mehrfachauswahl, wirkt der Befehl auf alle ausgewählten Elemente.
   */
  const resolveNodes = async (arg?: { nodeId?: string }): Promise<NaviNode[]> => {
    if (arg && typeof arg.nodeId === 'string') {
      const n = model.byId.get(arg.nodeId);
      if (!n) return [];
      return selection.includes(n.id) ? model.prune(nodesOf(selection)) : [n];
    }
    if (selection.length) return model.prune(nodesOf(selection));
    const ed = vscode.window.activeTextEditor;
    if (!ed) return [];
    await model.ensureFresh(ed.document);
    const n = model.deepestAt(ed.selection.active);
    return n ? [n] : [];
  };

  /** Elemente im Editor auswählen (Mehrfachauswahl = mehrere Selektionen). */
  const selectInEditor = async (nodes: NaviNode[], opts: { inner?: boolean; focus?: boolean; primary?: NaviNode; cursorOnly?: boolean } = {}) => {
    if (!nodes.length) return;
    const ed = await editorFor(!opts.focus);
    if (!ed) return;
    const primary = opts.primary && nodes.includes(opts.primary) ? opts.primary : nodes[0];
    const ordered = [primary, ...nodes.filter((n) => n !== primary)];
    ignoreFollowUntil = Date.now() + 400;
    ed.selections = ordered.map((n) => {
      if (opts.cursorOnly) return new vscode.Selection(n.selectionRange.start, n.selectionRange.start);
      const r = opts.inner ? n.innerRange : n.range;
      return new vscode.Selection(r.start, r.end);
    });
    const s = primary.range.start;
    ed.revealRange(new vscode.Range(s, s), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  };

  /** Bereich auf ganze Zeilen erweitern, wenn das Element allein auf seinen Zeilen steht. */
  const fullLines = (doc: vscode.TextDocument, r: vscode.Range): vscode.Range =>
    standsAlone(doc, r)
      ? new vscode.Range(new vscode.Position(r.start.line, 0), doc.lineAt(r.end.line).rangeIncludingLineBreak.end)
      : r;

  const fold = async (cmd: string, lines: number[], extra: object = {}) => {
    if (!(await editorFor(true)) || !lines.length) return;
    await vscode.commands.executeCommand(cmd, { levels: 1, direction: 'up', selectionLines: [...new Set(lines)], ...extra });
  };

  const broadcast = (msg: unknown) => views.forEach((v) => v.post(msg));

  /* ---------------- Cursor → Navigator ---------------- */

  const followNow = async (ed = vscode.window.activeTextEditor) => {
    if (!ed || ed.document !== model.doc || !cfg().get<boolean>('followCursor', true)) return;
    await model.ensureFresh(ed.document);
    let ids: string[] = [];
    const exact = ed.selections.filter((s) => !s.isEmpty).map((s) => model.exactAt(s));
    if (exact.length && exact.every(Boolean)) ids = exact.map((n) => n!.id);
    else {
      const n = model.deepestAt(ed.selection.active);
      if (n) ids = [n.id];
    }
    selection = ids;
    broadcast({ type: 'select', ids, reveal: true });
  };

  /* ---------------- Nachrichten aus der Webview ---------------- */

  const onMessage = async (view: NaviWebview, m: WebviewMessage) => {
    switch (m.type) {
      case 'ready':
        view.postTree();
        followNow();
        break;
      case 'select': {
        selection = m.ids;
        const nodes = nodesOf(m.ids);
        const reveal = cfg().get<string>('clickAction', 'select') === 'reveal';
        await selectInEditor(nodes, {
          primary: model.byId.get(m.primary),
          focus: m.focusEditor && cfg().get<boolean>('focusEditorOnClick', true),
          cursorOnly: reveal,
        });
        // Andere Navigator-Ansicht (Explorer/Seitenleiste) mitziehen
        views.filter((v) => v !== view).forEach((v) => v.post({ type: 'select', ids: m.ids, reveal: false }));
        break;
      }
      case 'command':
        await vscode.commands.executeCommand(m.command, { nodeId: m.id });
        break;
      case 'drop': {
        const doc = model.doc;
        if (!doc || m.version !== model.version || doc.version !== model.version) {
          vscode.window.showWarningMessage('Espresso Navi: Das Dokument hat sich geändert – bitte erneut ziehen.');
          return;
        }
        const nodes = model.prune(nodesOf(m.ids));
        const target = model.byId.get(m.target);
        if (!nodes.length || !target || nodes.some((n) => n.range.contains(target.range))) return;
        await moveNodes(doc, nodes, target, m.pos);
        break;
      }
    }
  };

  for (const id of VIEW_IDS) {
    const v = new NaviWebview(ctx.extensionUri, model, onMessage);
    views.push(v);
    ctx.subscriptions.push(vscode.window.registerWebviewViewProvider(id, v));
  }
  ctx.subscriptions.push(model.onDidChange(() => views.forEach((v) => v.postTree())));

  /* ---------------- Ereignisse ---------------- */

  if (isRelevant(vscode.window.activeTextEditor)) model.rebuild(vscode.window.activeTextEditor!.document);

  let changeTimer: NodeJS.Timeout | undefined;
  let followTimer: NodeJS.Timeout | undefined;
  ctx.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(async (ed) => {
      if (!isRelevant(ed)) return;
      selection = [];
      await model.rebuild(ed!.document);
      followNow(ed);
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document !== model.doc) return;
      clearTimeout(changeTimer);
      changeTimer = setTimeout(() => model.rebuild(e.document), 400);
    }),
    vscode.workspace.onDidCloseTextDocument((d) => {
      if (d === model.doc) model.rebuild(undefined);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('espressoNavi') && model.doc) model.rebuild(model.doc);
    }),
    vscode.window.onDidChangeTextEditorSelection((e) => {
      if (e.textEditor.document !== model.doc || Date.now() < ignoreFollowUntil) return;
      clearTimeout(followTimer);
      followTimer = setTimeout(() => followNow(e.textEditor), 150);
    }),
    vscode.languages.registerFoldingRangeProvider(
      FOLD_LANGS.map((language) => ({ language })),
      new NaviFoldingProvider(),
    ),
  );

  /* ---------------- Befehle ---------------- */

  const reg = (id: string, fn: (...args: any[]) => unknown) =>
    ctx.subscriptions.push(vscode.commands.registerCommand(id, fn));

  reg('espressoNavi.refresh', () => {
    const ed = vscode.window.activeTextEditor;
    return model.rebuild(isRelevant(ed) ? ed!.document : model.doc);
  });

  reg('espressoNavi.collapseTree', () => broadcast({ type: 'collapseAll' }));
  reg('espressoNavi.expandTree', () => broadcast({ type: 'expandAll' }));

  reg('espressoNavi.select', async (arg) => selectInEditor(await resolveNodes(arg), { focus: true }));
  reg('espressoNavi.selectInner', async (arg) => selectInEditor(await resolveNodes(arg), { focus: true, inner: true }));

  reg('espressoNavi.toggleFold', async (arg) => {
    const nodes = await resolveNodes(arg);
    const ed = await editorFor(true);
    if (!nodes.length || !ed) return;
    ignoreFollowUntil = Date.now() + 400;
    ed.selections = nodes.map((n) => new vscode.Selection(n.range.start, n.range.start));
    await vscode.commands.executeCommand('editor.toggleFold');
  });

  reg('espressoNavi.fold', async (arg) => fold('editor.fold', (await resolveNodes(arg)).map((n) => n.range.start.line)));
  reg('espressoNavi.unfold', async (arg) => fold('editor.unfold', (await resolveNodes(arg)).map((n) => n.range.start.line)));

  reg('espressoNavi.foldChildren', async (arg) => {
    const lines = (await resolveNodes(arg))
      .flatMap((n) => n.children)
      .filter((c) => c.range.end.line > c.range.start.line)
      .map((c) => c.range.start.line);
    await fold('editor.fold', lines);
  });

  reg('espressoNavi.unfoldRecursive', async (arg) =>
    fold('editor.unfold', (await resolveNodes(arg)).map((n) => n.range.start.line), { levels: 1000, direction: 'down' }),
  );

  reg('espressoNavi.copy', async (arg) => {
    const nodes = await resolveNodes(arg);
    const doc = model.doc;
    if (!nodes.length || !doc) return;
    await vscode.env.clipboard.writeText(nodes.map((n) => doc.getText(n.range)).join('\n'));
    vscode.window.setStatusBarMessage(`Espresso Navi: ${nodes.length === 1 ? `„${nodes[0].name}"` : `${nodes.length} Elemente`} kopiert`, 2000);
  });

  const remove = async (nodes: NaviNode[]) => {
    const ed = await editorFor(true);
    if (!ed || !nodes.length) return;
    selection = [];
    await ed.edit((b) => nodes.forEach((n) => b.delete(fullLines(ed.document, n.range))));
  };

  reg('espressoNavi.cut', async (arg) => {
    const nodes = await resolveNodes(arg);
    const doc = model.doc;
    if (!nodes.length || !doc) return;
    await vscode.env.clipboard.writeText(nodes.map((n) => doc.getText(fullLines(doc, n.range))).join(''));
    await remove(nodes);
  });

  reg('espressoNavi.delete', async (arg) => remove(await resolveNodes(arg)));

  reg('espressoNavi.foldAllEditor', async () => {
    if (await editorFor(true)) await vscode.commands.executeCommand('editor.foldAll');
  });

  reg('espressoNavi.unfoldAllEditor', async () => {
    if (await editorFor(true)) await vscode.commands.executeCommand('editor.unfoldAll');
  });

  reg('espressoNavi.selectCurrent', async () => {
    const ed = vscode.window.activeTextEditor;
    if (!ed) return;
    await model.ensureFresh(ed.document);
    const n = model.deepestAt(ed.selection.active);
    if (n) ed.selection = new vscode.Selection(n.range.start, n.range.end);
  });

  // Auswahl schrittweise erweitern: Inhalt → ganzes Element → Elternelement …
  reg('espressoNavi.selectParent', async () => {
    const ed = vscode.window.activeTextEditor;
    if (!ed) return;
    await model.ensureFresh(ed.document);
    const sel = ed.selection;
    let n = model.deepestAt(sel);
    while (n) {
      if (!n.innerRange.isEmpty && n.innerRange.contains(sel) && !n.innerRange.isEqual(sel)) {
        ed.selection = new vscode.Selection(n.innerRange.start, n.innerRange.end);
        return;
      }
      if (!n.range.isEqual(sel)) {
        ed.selection = new vscode.Selection(n.range.start, n.range.end);
        return;
      }
      n = n.parent;
    }
  });
}

export function deactivate(): void {}
