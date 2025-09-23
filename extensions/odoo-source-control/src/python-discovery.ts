/**
 * @file python-discovery.ts
 * @description Python version discovery and virtual environment detection
 * @copyright (c) 2024 Cybrosys Matrix
 * @license MIT
 */

import * as fs from 'fs';
import * as path from 'path';
import { exec } from 'child_process';

export interface PythonVersion {
  path: string;
  version: string;
}

/**
 * Discovers all available Python versions on the system
 */
export async function discoverPythonVersions(): Promise<PythonVersion[]> {
  const cp = require('child_process');
  const os = require('os');
  const isWindows = os.platform() === 'win32';

  let pythonVersions: PythonVersion[] = [];

  // Common Python executable names to check
  const pythonNames = isWindows ?
    ['python', 'python3', 'python3.8', 'python3.9', 'python3.10', 'python3.11', 'python3.12', 'python3.13'] :
    ['python', 'python3', 'python3.8', 'python3.9', 'python3.10', 'python3.11', 'python3.12', 'python3.13'];

  // Check each Python executable
  for (const pythonName of pythonNames) {
    try {
      // Try to get the full path and version
      const pythonPath = isWindows ?
        cp.execSync(`where ${pythonName}`, { encoding: 'utf8', timeout: 5000 }).trim().split('\n')[0] :
        cp.execSync(`which ${pythonName}`, { encoding: 'utf8', timeout: 5000 }).trim();

      if (pythonPath && fs.existsSync(pythonPath)) {
        try {
          const versionOutput = cp.execSync(`"${pythonPath}" --version`, { encoding: 'utf8', timeout: 5000 }).trim();
          const versionMatch = versionOutput.match(/Python (\d+\.\d+\.\d+)/);
          if (versionMatch) {
            const version = versionMatch[1];
            // Avoid duplicates by checking if this path is already added
            if (!pythonVersions.some(pv => pv.path === pythonPath)) {
              pythonVersions.push({ path: pythonPath, version });
            }
          }
        } catch (versionError) {
          // Skip if can't get version
        }
      }
    } catch (pathError) {
      // Skip if executable not found
    }
  }

  // Add common installation paths
  const commonPaths = await discoverCommonPythonPaths(isWindows);
  for (const pythonInfo of commonPaths) {
    if (!pythonVersions.some(pv => pv.path === pythonInfo.path)) {
      pythonVersions.push(pythonInfo);
    }
  }

  // Additional discovery for platform-specific installations
  const platformPaths = await discoverPlatformSpecificPython(isWindows);
  for (const pythonInfo of platformPaths) {
    if (!pythonVersions.some(pv => pv.path === pythonInfo.path)) {
      pythonVersions.push(pythonInfo);
    }
  }

  // Remove exact path duplicates (but keep different paths for same version)
  const uniquePythonVersions: PythonVersion[] = [];
  const seenPaths = new Set<string>();

  for (const pythonInfo of pythonVersions) {
    if (!seenPaths.has(pythonInfo.path)) {
      seenPaths.add(pythonInfo.path);
      uniquePythonVersions.push(pythonInfo);
    }
  }

  // Sort by version number (descending - newest first), then by path
  uniquePythonVersions.sort((a, b) => {
    const aVersion = a.version.split('.').map(Number);
    const bVersion = b.version.split('.').map(Number);
    for (let i = 0; i < Math.max(aVersion.length, bVersion.length); i++) {
      const aPart = aVersion[i] || 0;
      const bPart = bVersion[i] || 0;
      if (aPart !== bPart) {
        return bPart - aPart; // Descending order
      }
    }
    // If versions are the same, sort by path alphabetically
    return a.path.localeCompare(b.path);
  });

  pythonVersions = uniquePythonVersions;

  console.log(`[discoverPythonVersions] Found Python versions:`, pythonVersions);
  return pythonVersions;
}

/**
 * Discovers Python installations in common paths
 */
async function discoverCommonPythonPaths(isWindows: boolean): Promise<PythonVersion[]> {
  const cp = require('child_process');
  const os = require('os');
  let pythonVersions: PythonVersion[] = [];
  let commonPaths: string[] = [];

  if (isWindows) {
    const username = os.userInfo().username;
    const versions = ['38', '39', '310', '311', '312', '313'];

    commonPaths = [
      // Standard Windows installations
      ...versions.map(v => `C:\\Python${v}\\python.exe`),
      ...versions.map(v => `C:\\Program Files\\Python${v}\\python.exe`),

      // User-specific installations (most common)
      ...versions.map(v => `C:\\Users\\${username}\\AppData\\Local\\Programs\\Python\\Python${v}\\python.exe`),

      // Microsoft Store Python
      `C:\\Users\\${username}\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe`,

      // Anaconda/Miniconda (common locations only)
      `C:\\Anaconda3\\python.exe`,
      `C:\\Users\\${username}\\Anaconda3\\python.exe`,
      `C:\\Miniconda3\\python.exe`,
      `C:\\Users\\${username}\\Miniconda3\\python.exe`
    ];
  } else {
    const isMac = process.platform === 'darwin';
    const homeDir = os.homedir();
    const versions = ['3.8', '3.10', '3.12'];

    let pyenvPaths: string[] = [];
    try {
      const pyenvRoot = path.join(homeDir, '.pyenv', 'versions');
      if (fs.existsSync(pyenvRoot)) {
        const dirs = fs.readdirSync(pyenvRoot);
        for (const dir of dirs) {
          if (versions.some(v => dir.startsWith(v))) {
            const candidate = path.join(pyenvRoot, dir, 'bin', 'python');
            if (fs.existsSync(candidate)) {
              pyenvPaths.push(candidate);
            }
          }
        }
      }
    } catch {
      // ignore pyenv errors
    }

    commonPaths = [
      // System Python
      '/usr/bin/python3',
      ...versions.map(v => `/usr/bin/python${v}`),

      // Local installations
      '/usr/local/bin/python3',
      ...versions.map(v => `/usr/local/bin/python${v}`),

      // Homebrew (most common Python source on macOS)
      ...(isMac ? [
        '/opt/homebrew/bin/python3', // Apple Silicon
        '/usr/local/bin/python3',    // Intel Mac
        '/opt/homebrew/opt/python@3.11/bin/python3',
        '/opt/homebrew/opt/python@3.12/bin/python3',
        '/usr/local/opt/python@3.11/bin/python3',
        '/usr/local/opt/python@3.12/bin/python3'
      ] : []),

      // Anaconda/Miniconda (common locations)
      `${homeDir}/anaconda3/bin/python`,
      `${homeDir}/miniconda3/bin/python`,

      // PyEnv (common for version management)
      `${homeDir}/.pyenv/shims/python3`,
      ...pyenvPaths
    ];
  }

  for (const pythonPath of commonPaths) {
    if (fs.existsSync(pythonPath)) {
      try {
        const versionOutput = cp.execSync(`"${pythonPath}" --version`, { encoding: 'utf8', timeout: 5000 }).trim();
        const versionMatch = versionOutput.match(/Python (\d+\.\d+\.\d+)/);
        if (versionMatch) {
          const version = versionMatch[1];
          // Avoid duplicates
          if (!pythonVersions.some(pv => pv.path === pythonPath)) {
            pythonVersions.push({ path: pythonPath, version });
          }
        }
      } catch (versionError) {
        // Skip if can't get version
      }
    }
  }

  return pythonVersions;
}

/**
 * Discovers platform-specific Python installations
 */
async function discoverPlatformSpecificPython(isWindows: boolean): Promise<PythonVersion[]> {
  const cp = require('child_process');
  let pythonVersions: PythonVersion[] = [];

  try {
    if (!isWindows) {
      // Check Homebrew Cellar for additional versions
      const homebrewPaths = [
        '/usr/local/Cellar',
        '/opt/homebrew/Cellar'
      ];

      for (const cellarPath of homebrewPaths) {
        if (fs.existsSync(cellarPath)) {
          try {
            const pythonDirs = fs.readdirSync(cellarPath).filter((dir: string) => dir.startsWith('python@'));
            for (const pythonDir of pythonDirs) {
              const versionDirs = fs.readdirSync(path.join(cellarPath, pythonDir));
              for (const versionDir of versionDirs) {
                const pythonPath = path.join(cellarPath, pythonDir, versionDir, 'bin', 'python3');
                if (fs.existsSync(pythonPath) && !pythonVersions.some(pv => pv.path === pythonPath)) {
                  try {
                    const versionOutput = cp.execSync(`"${pythonPath}" --version`, { encoding: 'utf8', timeout: 5000 }).trim();
                    const versionMatch = versionOutput.match(/Python (\d+\.\d+\.\d+)/);
                    if (versionMatch) {
                      const version = versionMatch[1];
                      pythonVersions.push({ path: pythonPath, version });
                    }
                  } catch (versionError) {
                    // Skip if can't get version
                  }
                }
              }
            }
          } catch (e) {
            // Skip if can't read Homebrew directory
          }
        }
      }
    } else {
      // Windows registry discovery for official Python installations
      try {
        const regOutput = cp.execSync('reg query "HKEY_LOCAL_MACHINE\\SOFTWARE\\Python\\PythonCore" /s /f "InstallPath" 2>nul', { encoding: 'utf8', timeout: 10000 });
        const regLines = regOutput.split('\n');
        for (const line of regLines) {
          if (line.includes('REG_SZ')) {
            const pathMatch = line.match(/REG_SZ\s+(.+)/);
            if (pathMatch) {
              const installPath = pathMatch[1].trim();
              const pythonPath = path.join(installPath, 'python.exe');
              if (fs.existsSync(pythonPath) && !pythonVersions.some(pv => pv.path === pythonPath)) {
                try {
                  const versionOutput = cp.execSync(`"${pythonPath}" --version`, { encoding: 'utf8', timeout: 5000 }).trim();
                  const versionMatch = versionOutput.match(/Python (\d+\.\d+\.\d+)/);
                  if (versionMatch) {
                    const version = versionMatch[1];
                    pythonVersions.push({ path: pythonPath, version });
                  }
                } catch (versionError) {
                  // Skip if can't get version
                }
              }
            }
          }
        }
      } catch (regError) {
        // Skip registry discovery if it fails
      }
    }
  } catch (discoveryError) {
    console.log(`[discoverPlatformSpecificPython] Discovery error:`, discoveryError);
  }

  return pythonVersions;
}

/**
 * Discovers virtual environments in the workspace
 */
export function discoverVirtualEnvironments(workspacePath: string): string[] {
  const os = require('os');
  const isWindows = os.platform() === 'win32';

  console.log(`[discoverVirtualEnvironments] OS Detection:`, { platform: os.platform(), isWindows });

  let venvs: string[] = [];
  try {
    const dirs = fs.readdirSync(workspacePath, { withFileTypes: true })
      .filter((d: any) => d.isDirectory());

    for (const dir of dirs) {
      // Check both Unix and Windows paths
      const venvPythonUnix = path.join(workspacePath, dir.name, 'bin', 'python');
      const venvPythonWindows = path.join(workspacePath, dir.name, 'Scripts', 'python.exe');

      if (isWindows) {
        if (fs.existsSync(venvPythonWindows)) {
          venvs.push(venvPythonWindows);
        } else if (fs.existsSync(venvPythonUnix)) {
          venvs.push(venvPythonUnix);
        }
      } else {
        if (fs.existsSync(venvPythonUnix)) {
          venvs.push(venvPythonUnix);
        } else if (fs.existsSync(venvPythonWindows)) {
          venvs.push(venvPythonWindows);
        }
      }
    }
  } catch (e) {
    console.log(`[discoverVirtualEnvironments] Error reading directories:`, e);
  }

  // Also check for .venv, .env, venv, env, etc.
  const venvNames = ['.venv', 'venv', '.env', 'env'];
  for (const venvName of venvNames) {
    const venvPythonUnix = path.join(workspacePath, venvName, 'bin', 'python');
    const venvPythonWindows = path.join(workspacePath, venvName, 'Scripts', 'python.exe');

    if (isWindows) {
      if (fs.existsSync(venvPythonWindows) && !venvs.includes(venvPythonWindows)) {
        venvs.push(venvPythonWindows);
      } else if (fs.existsSync(venvPythonUnix) && !venvs.includes(venvPythonUnix)) {
        venvs.push(venvPythonUnix);
      }
    } else {
      if (fs.existsSync(venvPythonUnix) && !venvs.includes(venvPythonUnix)) {
        venvs.push(venvPythonUnix);
      } else if (fs.existsSync(venvPythonWindows) && !venvs.includes(venvPythonWindows)) {
        venvs.push(venvPythonWindows);
      }
    }
  }

  console.log(`[discoverVirtualEnvironments] Found venvs:`, venvs);
  return venvs;
}