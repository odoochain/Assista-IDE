/**
 * @file path-detector.ts
 * @description Path detection utilities for Odoo development environment
 * @copyright (c) 2024 Cybrosys Matrix
 * @license MIT
 */

import * as fs from 'fs';
import * as path from 'path';

export interface ProjectPaths {
  pythonPath: string;
  odooBinPath: string;
  confPath: string;
}

/**
 * Detects all project-related paths for the given workspace
 */
export function detectProjectPaths(workspacePath: string): ProjectPaths {
  const pythonPath = detectPythonPath(workspacePath);
  const odooBinPath = detectOdooBinPath(workspacePath);
  const confPath = detectConfPath(workspacePath);

  return {
    pythonPath,
    odooBinPath,
    confPath
  };
}

/**
 * Detects Python interpreter path, prioritizing virtual environments
 */
export function detectPythonPath(workspacePath: string): string {
  // Detect OS
  const os = process.platform;
  const isWindows = os === 'win32';

  // Priority order for virtual environment Python detection
  const venvPaths = isWindows ? [
    // Windows paths
    path.join(workspacePath, 'venv', 'Scripts', 'python.exe'),
    path.join(workspacePath, '.venv', 'Scripts', 'python.exe'),
    path.join(workspacePath, 'env', 'Scripts', 'python.exe'),
    path.join(workspacePath, '.env', 'Scripts', 'python.exe'),
    path.join(workspacePath, 'venv', 'Scripts', 'python3.exe'),
    path.join(workspacePath, '.venv', 'Scripts', 'python3.exe'),
    path.join(workspacePath, 'env', 'Scripts', 'python3.exe'),
    path.join(workspacePath, '.env', 'Scripts', 'python3.exe')
  ] : [
    // Unix/Linux/macOS paths
    path.join(workspacePath, 'venv', 'bin', 'python'),
    path.join(workspacePath, '.venv', 'bin', 'python'),
    path.join(workspacePath, 'env', 'bin', 'python'),
    path.join(workspacePath, '.env', 'bin', 'python'),
    path.join(workspacePath, 'venv', 'bin', 'python3'),
    path.join(workspacePath, '.venv', 'bin', 'python3'),
    path.join(workspacePath, 'env', 'bin', 'python3'),
    path.join(workspacePath, '.env', 'bin', 'python3')
  ];

  // First, try to find virtual environment Python
  for (const venvPath of venvPaths) {
    if (fs.existsSync(venvPath)) {
      console.log(`[detectPythonPath] Found Python at: ${venvPath} (OS: ${os})`);
      return venvPath;
    }
  }

  // If no virtual environment found, suggest creating one
  const fallbackPath = isWindows ?
    path.join(workspacePath, 'venv', 'Scripts', 'python.exe') :
    path.join(workspacePath, 'venv', 'bin', 'python');

  console.log(`[detectPythonPath] No venv found, suggesting: ${fallbackPath} (OS: ${os})`);
  return fallbackPath;
}

/**
 * Detects Odoo binary path in the project directory
 */
export function detectOdooBinPath(workspacePath: string): string {
  // Look for odoo-bin in the project directory
  const possiblePaths = [
    path.join(workspacePath, 'odoo-bin'),
    path.join(workspacePath, 'odoo', 'odoo-bin'),
    path.join(workspacePath, 'src', 'odoo-bin'),
    path.join(workspacePath, 'odoo-bin.py')
  ];

  for (const binPath of possiblePaths) {
    if (fs.existsSync(binPath)) {
      return binPath;
    }
  }

  return path.join(workspacePath, 'odoo-bin');
}

/**
 * Detects Odoo configuration file path
 */
export function detectConfPath(workspacePath: string): string {
  try {
    // Read all files in the workspace directory
    const files = fs.readdirSync(workspacePath);

    // Filter .conf files
    const confFiles = files.filter(file => file.endsWith('.conf'));

    if (confFiles.length > 0) {
      // Prefer odoo.conf if exists, otherwise use the first .conf file
      const preferredConf = confFiles.find(file => file === 'odoo.conf') || confFiles[0];
      const confPath = path.join(workspacePath, preferredConf);
      console.log(`Found config file at: ${confPath}`);
      return confPath;
    }
  } catch (error) {
    console.error('Error reading directory for .conf files:', error);
  }

  console.log('No .conf file found, using default');
  return path.join(workspacePath, 'odoo.conf');
}