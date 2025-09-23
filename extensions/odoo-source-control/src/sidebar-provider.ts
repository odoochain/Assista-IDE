/**
 * @file sidebar-provider.ts
 * @description WebView provider for the Odoo Source Control sidebar
 * @copyright (c) 2024 Cybrosys Matrix
 * @license MIT
 */

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { handleWebviewMessage, MessageHandlerContext } from './message-handlers';

export class SidebarProvider implements vscode.WebviewViewProvider {
  private _view?: vscode.WebviewView;
  private _html: string;

  constructor(private readonly context: vscode.ExtensionContext) {
    // Read the HTML file at construction
    const htmlPath = path.join(context.extensionPath, 'webview', 'index.html');
    this._html = fs.readFileSync(htmlPath, 'utf8');
  }

  /**
   * Resolves the webview view and sets up message handling
   */
  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this._view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.file(this.context.extensionPath)]
    };
    webviewView.webview.html = this.getHtmlForWebview(webviewView.webview);

    // Set up message handling
    this.setupMessageHandling(webviewView);
  }

  /**
   * Sets up message handling between webview and extension
   */
  private setupMessageHandling(webviewView: vscode.WebviewView): void {
    const messageHandlerContext: MessageHandlerContext = {
      context: this.context,
      postMessage: (message: any) => webviewView.webview.postMessage(message)
    };

    // Listen for messages from the webview
    webviewView.webview.onDidReceiveMessage(async (message) => {
      await handleWebviewMessage(message, messageHandlerContext);
    });
  }

  /**
   * Generates HTML for the webview with proper resource URIs
   */
  getHtmlForWebview(webview: vscode.Webview): string {
    // Get the local path to the webview folder
    const webviewPath = path.join(this.context.extensionPath, 'webview');
    
    // Convert paths to webview URIs
    const stylesUri = webview.asWebviewUri(vscode.Uri.file(path.join(webviewPath, 'styles', 'main.css')));
    const utilsUri = webview.asWebviewUri(vscode.Uri.file(path.join(webviewPath, 'scripts', 'utils.js')));
    const debuggerUri = webview.asWebviewUri(vscode.Uri.file(path.join(webviewPath, 'scripts', 'debugger.js')));
    const pullUri = webview.asWebviewUri(vscode.Uri.file(path.join(webviewPath, 'scripts', 'pull.js')));
    const confUri = webview.asWebviewUri(vscode.Uri.file(path.join(webviewPath, 'scripts', 'conf.js')));
    const venvOnlyUri = webview.asWebviewUri(vscode.Uri.file(path.join(webviewPath, 'scripts', 'venv-only.js')));
    const mainUri = webview.asWebviewUri(vscode.Uri.file(path.join(webviewPath, 'scripts', 'main.js')));

    // Replace the relative paths with webview URIs
    return this._html
      .replace('styles/main.css', stylesUri.toString())
      .replace('scripts/utils.js', utilsUri.toString())
      .replace('scripts/debugger.js', debuggerUri.toString())
      .replace('scripts/pull.js', pullUri.toString())
      .replace('scripts/conf.js', confUri.toString())
      .replace('scripts/venv-only.js', venvOnlyUri.toString())
      .replace('scripts/main.js', mainUri.toString());
  }

  /**
   * Posts a message to the webview
   */
  postMessageToWebview(message: any): void {
    this._view?.webview.postMessage(message);
  }

  /**
   * Focuses the webview
   */
  focus(): void {
    if (this._view) {
      this._view.show?.(true);
    }
  }
}