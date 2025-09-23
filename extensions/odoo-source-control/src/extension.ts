/**
 * @file extension.ts
 * @description Main extension entry point for Odoo Source Control
 * @copyright (c) 2024 Cybrosys Matrix
 * @license MIT
 */

import * as vscode from 'vscode';
import { handlePullSource, handleCreateConfig, handleConfigDebugger } from './handlers';
import { SidebarProvider } from './sidebar-provider';

export function activate(context: vscode.ExtensionContext) {
  // Register a command to pull Odoo source code
  let pullSourceCommand = vscode.commands.registerCommand('odoo-source-control.pullSource', () => {
    handlePullSource();
  });

  context.subscriptions.push(pullSourceCommand);

  // Register a command to create config
  let createConfigCommand = vscode.commands.registerCommand('odoo-source-control.createConfig', () => {
    handleCreateConfig(context);
  });

  context.subscriptions.push(createConfigCommand);

  // Register a command to configure debugger
  let configDebuggerCommand = vscode.commands.registerCommand('odoo-source-control.configDebugger', () => {
    handleConfigDebugger();
  });

  context.subscriptions.push(configDebuggerCommand);

  let sidebarProviderInstance: SidebarProvider | undefined;

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      'odoo-source-control.SidebarProvider',
      sidebarProviderInstance = new SidebarProvider(context)
    )
  );

  // Add command to show debugger sidebar and focus debugger section
  let showDebuggerSidebarCommand = vscode.commands.registerCommand('odoo-source-control.showDebuggerSidebar', async () => {
    // Focus the sidebar
    await vscode.commands.executeCommand('workbench.view.extension.odoo-source-control-activitybar');
    // Show the webview if not already visible
    sidebarProviderInstance?.focus();
    // Send message to webview to show debugger section
    sidebarProviderInstance?.postMessageToWebview({ type: 'showDebugger' });
  });
  context.subscriptions.push(showDebuggerSidebarCommand);

  // Automatically open the sidebar when the extension is activated
  // if (vscode.workspace.workspaceFolders) {
  //   vscode.commands.executeCommand('odoo-source-control.SidebarProvider.focus');
  // }
}

export function deactivate() { }
