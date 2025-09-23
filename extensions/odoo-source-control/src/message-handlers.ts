/**
 * @file message-handlers.ts
 * @description WebView message handlers for all extension functionality
 * @copyright (c) 2024 Cybrosys Matrix
 * @license MIT
 */

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { handlePullSource, handleCreateConfig, handleConfigDebugger, handleVenvOnly } from './handlers';
import { detectProjectPaths, ProjectPaths } from './path-detector';
import { discoverPythonVersions, discoverVirtualEnvironments, PythonVersion } from './python-discovery';
import { discoverConfigFiles, parseOdooConfig, parseDebuggerConfig, testConfigurationPaths } from './config-parser';

export interface MessageHandlerContext {
  context: vscode.ExtensionContext;
  postMessage: (message: any) => void;
}

/**
 * Main message handler that routes messages to appropriate handlers
 */
export async function handleWebviewMessage(message: any, handlerContext: MessageHandlerContext): Promise<void> {
  console.log(`[Extension Host] Received message from webview:`, message);

  switch (message.type) {
    case 'pullOdooSource':
      await handlePullOdooSource(message, handlerContext);
      break;
    case 'createOdooConf':
      await handleCreateOdooConf(message, handlerContext);
      break;
    case 'configureDebugger':
      await handleConfigureDebugger(message, handlerContext);
      break;
    case 'createVenvOnly':
      await handleCreateVenvOnly(message, handlerContext);
      break;
    case 'testDebuggerConfig':
      await handleTestDebuggerConfig(message, handlerContext);
      break;
    case 'getDebuggerConfig':
      await handleGetDebuggerConfig(message, handlerContext);
      break;
    case 'listVenvs':
      await handleListVenvs(message, handlerContext);
      break;
    case 'listConfs':
      await handleListConfs(message, handlerContext);
      break;
    case 'browseDirectory':
      await handleBrowseDirectory(message, handlerContext);
      break;
    case 'listPythonVersions':
      await handleListPythonVersions(message, handlerContext);
      break;
    case 'readConfFile':
      await handleReadConfFile(message, handlerContext);
      break;
    default:
      console.warn(`[MessageHandler] Unknown message type: ${message.type}`);
  }
}

/**
 * Handle pull Odoo source code request
 */
async function handlePullOdooSource(message: any, { postMessage }: MessageHandlerContext): Promise<void> {
  await handlePullSource(message);
  postMessage({ type: 'status', message: 'Odoo source code pulled (if no errors).' });
}

/**
 * Handle create Odoo configuration request
 */
async function handleCreateOdooConf(message: any, { context, postMessage }: MessageHandlerContext): Promise<void> {
  await handleCreateConfig(context, message);
  postMessage({ type: 'status', message: 'Odoo config file created (if no errors).' });
}

/**
 * Handle configure debugger request
 */
async function handleConfigureDebugger(message: any, { postMessage }: MessageHandlerContext): Promise<void> {
  await handleConfigDebugger(message);
  postMessage({ type: 'status', message: 'Odoo debugger configured (if no errors).' });
}

/**
 * Handle create virtual environment only request
 */
async function handleCreateVenvOnly(message: any, { postMessage }: MessageHandlerContext): Promise<void> {
  await handleVenvOnly(message);
  postMessage({ type: 'status', message: 'Virtual environment setup complete (if no errors).' });
}

/**
 * Handle test debugger configuration request
 */
async function handleTestDebuggerConfig(message: any, { postMessage }: MessageHandlerContext): Promise<void> {
  const { pythonPath, odooBinPath, confPath } = message;
  const results = testConfigurationPaths(pythonPath, odooBinPath, confPath);
  postMessage({ type: 'testDebuggerConfigResult', results });
}

/**
 * Handle get debugger configuration request
 */
async function handleGetDebuggerConfig(message: any, { postMessage }: MessageHandlerContext): Promise<void> {
  const workspaceFolders = vscode.workspace.workspaceFolders;
  if (workspaceFolders && workspaceFolders.length > 0) {
    const workspacePath = workspaceFolders[0].uri.fsPath;
    
    // Try to parse existing debugger config
    const existingConfig = parseDebuggerConfig(workspacePath);
    
    if (existingConfig) {
      const responseMessage = {
        type: 'debuggerConfig',
        ...existingConfig
      };
      postMessage(responseMessage);
    } else {
      // Use detected project paths as defaults
      const defaultConfig = detectProjectPaths(workspacePath);
      const responseMessage = {
        type: 'debuggerConfig',
        ...defaultConfig
      };
      postMessage(responseMessage);
    }
  }
}

/**
 * Handle list virtual environments request
 */
async function handleListVenvs(message: any, { postMessage }: MessageHandlerContext): Promise<void> {
  const workspaceFolders = vscode.workspace.workspaceFolders;
  if (workspaceFolders && workspaceFolders.length > 0) {
    const workspacePath = workspaceFolders[0].uri.fsPath;
    const venvs = discoverVirtualEnvironments(workspacePath);
    postMessage({ type: 'venvList', venvs });
  }
}

/**
 * Handle list configuration files request
 */
async function handleListConfs(message: any, { postMessage }: MessageHandlerContext): Promise<void> {
  const workspaceFolders = vscode.workspace.workspaceFolders;
  if (workspaceFolders && workspaceFolders.length > 0) {
    const workspacePath = workspaceFolders[0].uri.fsPath;
    const { confFiles, defaultConfPath } = discoverConfigFiles(workspacePath);
    postMessage({ type: 'confList', confFiles, defaultConfPath });
  }
}

/**
 * Handle browse directory request
 */
async function handleBrowseDirectory(message: any, { postMessage }: MessageHandlerContext): Promise<void> {
  const result = await vscode.window.showOpenDialog({
    canSelectFiles: false,
    canSelectFolders: true,
    canSelectMany: false,
    openLabel: 'Select Target Directory'
  });

  if (result && result.length > 0) {
    postMessage({
      type: 'directorySelected',
      path: result[0].fsPath
    });
  }
}

/**
 * Handle list Python versions request
 */
async function handleListPythonVersions(message: any, { postMessage }: MessageHandlerContext): Promise<void> {
  try {
    const pythonVersions = await discoverPythonVersions();
    postMessage({ type: 'pythonVersionsList', pythonVersions });
  } catch (error) {
    console.error('[handleListPythonVersions] Error:', error);
    postMessage({ type: 'pythonVersionsList', pythonVersions: [] });
  }
}

/**
 * Handle read configuration file request
 */
async function handleReadConfFile(message: any, { postMessage }: MessageHandlerContext): Promise<void> {
  try {
    const confPath = message.path;
    if (confPath && fs.existsSync(confPath)) {
      const data = parseOdooConfig(confPath);
      postMessage({ type: 'confFileData', data });
    } else {
      postMessage({ type: 'confFileData', data: null, error: 'File not found' });
    }
  } catch (e) {
    postMessage({ type: 'confFileData', data: null, error: String(e) });
  }
}