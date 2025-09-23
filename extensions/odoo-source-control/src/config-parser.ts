/**
 * @file config-parser.ts
 * @description Configuration file parsing and validation utilities
 * @copyright (c) 2024 Cybrosys Matrix
 * @license MIT
 */

import * as fs from 'fs';
import * as path from 'path';

export interface OdooConfig {
  [key: string]: string | undefined;
  admin_passwd?: string;
  db_name?: string;
  xmlrpc_port?: string;
  http_port?: string;
  db_host?: string;
  db_user?: string;
  db_password?: string;
  addons_path?: string;
  logfile?: string;
  proxy_mode?: string;
  max_cron_threads?: string;
  workers?: string;
  limit_memory_soft?: string;
  limit_memory_hard?: string;
  dev?: string;
  log_level?: string;
}

export interface LaunchConfig {
  version: string;
  configurations: Array<{
    name: string;
    type: string;
    request: string;
    program: string;
    args: string[];
    python: string;
    [key: string]: any;
  }>;
}

/**
 * Parses an Odoo configuration file (INI format)
 */
export function parseOdooConfig(configPath: string): OdooConfig | null {
  try {
    if (!fs.existsSync(configPath)) {
      return null;
    }

    const content = fs.readFileSync(configPath, 'utf8');
    const data: OdooConfig = {};

    content.split(/\r?\n/).forEach(line => {
      line = line.trim();
      if (!line || line.startsWith(';') || line.startsWith('#') || line.startsWith('[')) {
        return;
      }
      
      const idx = line.indexOf('=');
      if (idx > -1) {
        const key = line.slice(0, idx).trim();
        const value = line.slice(idx + 1).trim();
        data[key] = value;
      }
    });

    return data;
  } catch (error) {
    console.error('Error parsing Odoo config:', error);
    return null;
  }
}

/**
 * Validates an Odoo configuration for required fields
 */
export function validateOdooConfig(config: OdooConfig): { valid: boolean; missing: string[] } {
  const requiredFields = ['db_host', 'db_user', 'db_password'];
  const missing = requiredFields.filter(field => !config[field]);
  
  return {
    valid: missing.length === 0,
    missing
  };
}

/**
 * Discovers configuration files in the workspace
 */
export function discoverConfigFiles(workspacePath: string): { confFiles: string[]; defaultConfPath: string } {
  let confFiles: string[] = [];
  let defaultConfPath = '';

  try {
    // Search for .conf files in the workspace directory
    const files = fs.readdirSync(workspacePath, { withFileTypes: true });
    for (const file of files) {
      if (file.isFile() && file.name.endsWith('.conf')) {
        confFiles.push(path.join(workspacePath, file.name));
      }
    }

    // Also search in subdirectories (one level deep)
    const dirs = files.filter((d: any) => d.isDirectory());
    for (const dir of dirs) {
      try {
        const subDirPath = path.join(workspacePath, dir.name);
        const subFiles = fs.readdirSync(subDirPath, { withFileTypes: true });
        for (const subFile of subFiles) {
          if (subFile.isFile() && subFile.name.endsWith('.conf')) {
            confFiles.push(path.join(subDirPath, subFile.name));
          }
        }
      } catch (e) {
        // ignore subdirectory read errors
      }
    }

    // Check launch.json for odoo.conf path
    defaultConfPath = extractConfigPathFromLaunchJson(workspacePath);

  } catch (e) {
    console.error('Error discovering config files:', e);
  }

  return { confFiles, defaultConfPath };
}

/**
 * Extracts configuration path from launch.json
 */
export function extractConfigPathFromLaunchJson(workspacePath: string): string {
  const launchJsonPath = path.join(workspacePath, '.vscode', 'launch.json');
  
  if (!fs.existsSync(launchJsonPath)) {
    return '';
  }

  try {
    const launchConfigContent = fs.readFileSync(launchJsonPath, 'utf8');
    const launchConfig: LaunchConfig = JSON.parse(launchConfigContent);

    // Find any configuration that looks like an Odoo debug config
    const odooDebugConfig = launchConfig.configurations?.find((c: any) => {
      // Check for common Odoo debug configuration names
      const name = c.name?.toLowerCase() || '';
      return name.includes('odoo') ||
        name.includes('debug') ||
        (c.program && c.program.includes('odoo-bin'));
    });

    if (odooDebugConfig && odooDebugConfig.args) {
      // Look for -c argument with improved handling
      for (let i = 0; i < odooDebugConfig.args.length; i++) {
        const arg = odooDebugConfig.args[i];
        if (arg === '-c' && i + 1 < odooDebugConfig.args.length) {
          let confPath = odooDebugConfig.args[i + 1];

          // Handle quoted paths (both single and double quotes)
          if (typeof confPath === 'string') {
            // Remove surrounding quotes if present
            confPath = confPath.replace(/^["']|["']$/g, '');

            // If it's a relative path, make it absolute
            if (!path.isAbsolute(confPath)) {
              confPath = path.resolve(workspacePath, confPath);
            }

            if (confPath && fs.existsSync(confPath)) {
              return confPath;
            }
          }
        }
      }
    }
  } catch (e) {
    console.error('Error reading launch.json:', e);
  }

  return '';
}

/**
 * Parses launch.json and extracts debugger configuration
 */
export function parseDebuggerConfig(workspacePath: string): {
  pythonPath?: string;
  odooBinPath?: string;
  confPath?: string;
  devReload?: boolean;
} | null {
  const launchJsonPath = path.join(workspacePath, '.vscode', 'launch.json');

  if (!fs.existsSync(launchJsonPath)) {
    return null;
  }

  try {
    const launchConfigContent = fs.readFileSync(launchJsonPath, 'utf8');
    const launchConfig: LaunchConfig = JSON.parse(launchConfigContent);
    const odooDebugConfig = launchConfig.configurations?.find((c: any) => c.name === 'Odoo Debug');

    if (odooDebugConfig) {
      const cIndex = odooDebugConfig.args.indexOf('-c');
      const confPath = cIndex > -1 && odooDebugConfig.args.length > cIndex + 1 ? odooDebugConfig.args[cIndex + 1] : '';
      const devReload = odooDebugConfig.args.includes('--dev=reload,qweb,xml,assets');

      return {
        pythonPath: odooDebugConfig.python,
        odooBinPath: odooDebugConfig.program,
        confPath: confPath,
        devReload: devReload
      };
    }
  } catch (e) {
    console.error('Error parsing debugger config:', e);
  }

  return null;
}

/**
 * Tests configuration paths for validity
 */
export function testConfigurationPaths(pythonPath: string, odooBinPath: string, confPath?: string): {
  python: { success: boolean; message: string };
  odoo: { success: boolean; message: string };
  conf?: { success: boolean; message: string };
} {
  const cp = require('child_process');
  const results: any = {};

  // Check Python path
  if (pythonPath && fs.existsSync(pythonPath)) {
    try {
      const pyVersion = cp.execSync(`"${pythonPath}" --version`).toString().trim();
      results.python = { success: true, message: `Python found: ${pyVersion}` };
    } catch (e) {
      results.python = { success: false, message: `Python not executable: ${(e as Error).message}` };
    }
  } else {
    results.python = { success: false, message: 'Python path does not exist.' };
  }

  // Check Odoo-bin path
  if (odooBinPath && fs.existsSync(odooBinPath)) {
    try {
      const odooVersion = cp.execSync(`"${pythonPath}" "${odooBinPath}" --version`).toString().trim();
      results.odoo = { success: true, message: `Odoo-bin found: ${odooVersion}` };
    } catch (e) {
      results.odoo = { success: false, message: `Odoo-bin not executable: ${(e as Error).message}` };
    }
  } else {
    results.odoo = { success: false, message: 'Odoo-bin path does not exist.' };
  }

  // Check conf file
  if (confPath) {
    if (fs.existsSync(confPath)) {
      try {
        const config = parseOdooConfig(confPath);
        if (config) {
          const validation = validateOdooConfig(config);
          if (validation.valid) {
            results.conf = { success: true, message: 'Conf file valid and all required fields present.' };
          } else {
            results.conf = { success: false, message: `Conf file missing fields: ${validation.missing.join(', ')}` };
          }
        } else {
          results.conf = { success: false, message: 'Conf file could not be parsed.' };
        }
      } catch (e) {
        results.conf = { success: false, message: `Conf file error: ${(e as Error).message}` };
      }
    } else {
      results.conf = { success: false, message: 'Conf file does not exist.' };
    }
  }

  return results;
}