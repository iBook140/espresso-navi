import * as vscode from 'vscode';
import { cfg, NaviModel } from './model';

export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'select'; ids: string[]; primary: string; focusEditor: boolean }
  | { type: 'command'; command: string; id: string }
  | { type: 'drop'; ids: string[]; target: string; pos: 'before' | 'after' | 'inside'; version: number };

export type MessageHandler = (view: NaviWebview, msg: WebviewMessage) => void | Promise<void>;

/** Navigator als Webview: eigene Baumdarstellung mit Drag & Drop und Mehrfachauswahl. */
export class NaviWebview implements vscode.WebviewViewProvider {
  private view?: vscode.WebviewView;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly model: NaviModel,
    private readonly onMessage: MessageHandler,
  ) {}

  get visible(): boolean {
    return !!this.view?.visible;
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    view.webview.options = { enableScripts: true, localResourceRoots: [media] };
    view.webview.html = this.html(view.webview, media);
    view.webview.onDidReceiveMessage((m: WebviewMessage) => this.onMessage(this, m));
    view.onDidChangeVisibility(() => {
      if (view.visible) this.postTree();
    });
    view.onDidDispose(() => (this.view = undefined));
  }

  post(msg: unknown): void {
    this.view?.webview.postMessage(msg);
  }

  postTree(): void {
    if (!this.view) return;
    const doc = this.model.doc;
    this.view.description = doc ? doc.fileName.split(/[\\/]/).pop() : undefined;
    const nodes = doc ? this.model.serialize() : [];
    this.post({
      type: 'tree',
      file: doc?.uri.toString() ?? '',
      version: this.model.version,
      expandDepth: cfg().get<number>('expandDepth', 2),
      nodes,
      message: !doc ? 'Kein Editor geöffnet.' : nodes.length ? '' : 'Keine Elemente gefunden.',
    });
  }

  private html(webview: vscode.Webview, media: vscode.Uri): string {
    const uri = (...p: string[]) => webview.asWebviewUri(vscode.Uri.joinPath(media, ...p));
    const nonce = Array.from({ length: 32 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
    return /* html */ `<!DOCTYPE html>
<html lang="de">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; font-src ${webview.cspSource}; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link href="${uri('codicons', 'codicon.css')}" rel="stylesheet" id="vscode-codicon-stylesheet">
  <link href="${uri('navi.css')}" rel="stylesheet">
</head>
<body>
  <div id="msg"></div>
  <div id="tree" tabindex="0" role="tree" aria-multiselectable="true"
       data-vscode-context='{"preventDefaultContextMenuItems": true}'>
    <div id="rows"></div>
    <div id="drop-line"></div>
  </div>
  <script nonce="${nonce}" src="${uri('navi.js')}"></script>
</body>
</html>`;
  }
}
