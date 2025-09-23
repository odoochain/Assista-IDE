/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import { log } from 'console';

const execAsync = promisify(exec);

const WHEEL_REPO = 'https://github.com/CybrosysAssista/Odoo-Wheels.git';

// Supported Python minor versions per Odoo version for wheel repository
const SUPPORTED_WHEEL_PY: Record<string, string[]> = {
    '14.0': ['3.8', '3.10'],
    '15.0': ['3.8', '3.10', '3.12'],
    '16.0': ['3.8', '3.10', '3.12'],
    '17.0': ['3.10', '3.12'],
    '18.0': ['3.10', '3.12'],
    '19.0': ['3.10', '3.12', '3.13'],
};

function getSupportedPythonVersionsForOdoo(odooVersion: string): string[] {
    return SUPPORTED_WHEEL_PY[odooVersion] || [];
}

/**
 * Get the appropriate venv branch based on Odoo version, Python version, and OS
 */
function getWheelsBranch(odooVersion: string, pythonVersion?: string): string {
    // Detect operating system
    const os = process.platform;
    const isMacOS = os === 'darwin';
    const isLinux = os === 'linux';
    const isWindows = os === 'win32';

    console.log(`[getWheelsBranch] OS Detection:`, { os, isMacOS, isLinux, isWindows });
    console.log(`[getWheelsBranch] Input parameters:`, { odooVersion });
    console.log(`[getWheelsBranch] Python version parameter:`, { pythonVersion });

    const supportedVersions = ['14.0', '15.0', '16.0', '17.0', '18.0', '19.0'];
    if (!supportedVersions.includes(odooVersion)) {
        throw new Error(`No wheel branch available for Odoo version ${odooVersion}. Available: ${supportedVersions.join(", ")}`);
    }

    // Normalize Python version (fallback to unknown)
    const pySegment = pythonVersion ? `-py${pythonVersion}` : '';

    if (isMacOS) {
        const branch = `${odooVersion}${pySegment}-macos`;
        console.log(`[getWheelsBranch] macOS selected branch:`, branch);
        return branch;
    }

    if (isLinux) {
        const branch = `${odooVersion}${pySegment}-linux`;
        console.log(`[getWheelsBranch] Linux selected branch:`, branch);
        return branch;
    }

    if (isWindows) {
        const branch = `${odooVersion}${pySegment}-windows`;
        console.log(`[getWheelsBranch] Windows selected branch:`, branch);
        return branch;
    }

    throw new Error(`Wheel branch not supported on ${os}. Only Linux, macOS, and Windows are supported.`);
}

/**
 * Execute git clone with progress reporting
 */
async function cloneWithProgress(
    repoUrl: string,
    targetPath: string,
    branch: string,
    progress?: (message: string) => void,
    type: 'venv' | 'odoo' | 'wheels' = 'venv'
): Promise<void> {
    return new Promise((resolve, reject) => {
        const cloneArgs = [
            'clone',
            '--depth', '1',
            '--branch', branch,
            '--progress',
            repoUrl,
            targetPath
        ];

        const typeLabel = type === 'venv' ? 'Odoo venv' : type === 'odoo' ? 'Odoo source code' : 'Wheel repository';
        const fullCommand = `git ${cloneArgs.join(' ')}`;

        console.log(`[${typeLabel}] Executing command:`, fullCommand);
        console.log(`[${typeLabel}] Target path:`, targetPath);
        console.log(`[${typeLabel}] Repository:`, repoUrl);
        console.log(`[${typeLabel}] Branch:`, branch);

        if (progress) progress(`Starting ${typeLabel} clone (branch: ${branch})...`);

        const gitProcess = spawn('git', cloneArgs);
        let errorOutput = '';
        let lastProgressTime = Date.now();

        gitProcess.stderr.on('data', (data) => {
            const output = data.toString();
            errorOutput += output;

            // Git clone progress comes through stderr
            const lines = output.split('\n');
            for (const line of lines) {
                if (line.includes('Cloning into')) {
                    if (progress) progress(`Initializing ${typeLabel} clone...`);
                } else if (line.includes('remote:')) {
                    const match = line.match(/remote:\s*(.+)/);
                    if (match && progress) {
                        const now = Date.now();
                        if (now - lastProgressTime > 500) { // Throttle progress updates
                            progress(`${typeLabel}: ${match[1].trim()}`);
                            lastProgressTime = now;
                        }
                    }
                } else if (line.includes('Receiving objects:')) {
                    const match = line.match(/Receiving objects:\s*(\d+)%/);
                    if (match && progress) {
                        progress(`Downloading ${typeLabel}: ${match[1]}%`);
                    }
                } else if (line.includes('Resolving deltas:')) {
                    const match = line.match(/Resolving deltas:\s*(\d+)%/);
                    if (match && progress) {
                        progress(`Processing ${typeLabel}: ${match[1]}%`);
                    }
                }
            }
        });

        gitProcess.on('close', (code) => {
            if (code === 0) {
                console.log(`[${typeLabel}] Clone completed successfully`);
                if (progress) progress(`${typeLabel} clone completed successfully`);
                resolve();
            } else {
                console.error(`[${typeLabel}] Clone failed with exit code:`, code);
                console.error(`[${typeLabel}] Error output:`, errorOutput);
                const errorMessage = errorOutput.includes('not found')
                    ? `Branch ${branch} not found in ${typeLabel} at ${repoUrl}`
                    : `Git clone failed with code ${code}: ${errorOutput}`;
                reject(new Error(errorMessage));
            }
        });

        gitProcess.on('error', (error) => {
            console.error(`[${typeLabel}] Process error:`, error.message);
            reject(new Error(`Git clone process error for ${typeLabel}: ${error.message}`));
        });
    });
}

/**
 * Setup virtual environment for Odoo version using Git clone
 */
export async function setupVirtualEnvironment(
    odooVersion: string,
    targetPath: string,
    progress?: (message: string) => void,
    pythonPath?: string
): Promise<{ venvPath: string; wheelsInstalled: boolean; }> {
    console.log(`[Setup Virtual Environment] Starting setup for Odoo ${odooVersion}${pythonPath ? ` with Python ${pythonPath}` : ''}`);
    console.log(`[Setup Virtual Environment] Target path:`, targetPath);

    const venvPath = path.join(targetPath, "venv");
    const tempWheelRepoPath = path.join(targetPath, "temp-wheel-repo");

    // Step 1: Remove old venv if it exists
    try {
        await fs.promises.rm(venvPath, { recursive: true, force: true });
        console.log("[Setup Virtual Environment] Existing venv removed.");
    } catch (err) {
        console.error("[Setup Virtual Environment] Failed to remove existing venv:", (err as Error).message);
    }
    progress?.(`[Setup Virtual Environment] Creating venv at ${venvPath}...`);

    try {
        const { stdout, stderr } = await execAsync(`"${pythonPath}" -m venv "${venvPath}"`);

        if (stdout) console.log(stdout);
        if (stderr) console.error(stderr);

        progress?.("[Setup Virtual Environment] Virtual environment created successfully!");
    } catch (error: any) {
        console.error("[Setup Virtual Environment] Failed to create virtual environment:", error.message);
        throw new Error(`Failed to create virtual environment: ${error.message}`);
    }

    try {

        // Determine the appropriate branch for the Odoo version
        let branch: string;
        try {
            const { stdout: verOut, stderr: verErr } = await execAsync(`"${pythonPath}" --version`);
            const versionOutput = verOut || verErr; // some pythons print to stderr
            const match = versionOutput.match(/Python\s+(\d+\.\d+)/);
            const pythonVersion = match ? match[1] : "unknown";

            console.log(`[Setup Virtual Environment] Detected Python version: ${pythonVersion}`);

            // If unsupported, show warning and return early with plain venv
            const supported = getSupportedPythonVersionsForOdoo(odooVersion);
            const isSupported = (pythonVersion !== 'unknown') && supported.length > 0 && supported.includes(pythonVersion);
            if (!isSupported) {
                const supportedText = supported.length > 0 ? supported.join(', ') : 'none';
                vscode.window.showWarningMessage(
                    `Selected combination may be unsupported: Odoo ${odooVersion} with Python ${pythonVersion}. Supported Python versions for ${odooVersion}: ${supportedText}. Creating a plain virtual environment without wheels.`,
                );
                progress?.(`Unsupported combination detected; created plain venv at ${venvPath} and skipping wheels installation.`);
                return { venvPath, wheelsInstalled: false };
            }

            branch = getWheelsBranch(odooVersion, pythonVersion);

            const os = process.platform;
            const isMacOS = os === 'darwin';
            const osInfo = isMacOS ? ' (macOS)' : ' (Linux)';
            console.log(`[Setup Virtual Environment] Selected branch:`, branch, osInfo);
        } catch (error) {
            console.error(`[Setup Virtual Environment] Branch selection failed:`, error);
            const os = process.platform;
            const isMacOS = os === 'darwin';
            const osInfo = isMacOS ? ' (macOS)' : ' (Linux)';
            throw new Error(
                `Wheel repository not available for Odoo version ${odooVersion}${osInfo}. Available: 14.0-16.0, 17.0 (py3.10/3.12), 18.0 (py3.10/3.12), 19.0 (py3.10/3.12/3.13)`
            );
        }

        // Create target directory if it doesn't exist
        if (!fs.existsSync(targetPath)) {
            await fs.promises.mkdir(targetPath, { recursive: true });
        }

        // Remove existing temporary wheel repo if it exists
        if (fs.existsSync(tempWheelRepoPath)) {
            await fs.promises.rm(tempWheelRepoPath, { recursive: true, force: true });
        }

        // Clone the wheel repository
        progress?.(`Cloning wheel repository for Odoo ${odooVersion}...`);
        await cloneWithProgress(WHEEL_REPO, tempWheelRepoPath, branch, progress, 'wheels');

        // Upgrade pip to the latest version
        progress?.(`Upgrading pip to the latest version...`);

        // Use the virtual environment's Python executable
        const pythonExec = process.platform === 'win32'
            ? path.join(venvPath, 'Scripts', 'python.exe')
            : path.join(venvPath, 'bin', 'python');

        // Use the virtual environment's pip executable for installation
        const pipPath = process.platform === 'win32'
            ? path.join(venvPath, 'Scripts', 'pip.exe')
            : path.join(venvPath, 'bin', 'pip');

        // Pip upgrade arguments
        const pipUpgradeArgs = ['-m', 'pip', 'install', '--upgrade', 'pip'];

        console.log(`[pip upgrade] Using python executable: ${pythonExec}`);
        console.log(`[pip upgrade] Command: ${pythonExec} ${pipUpgradeArgs.join(' ')}`);

        const pipUpgradeProcess = spawn(pythonExec, pipUpgradeArgs);

        let pipUpgradeOutput = '';
        let lastPipUpgradeTime = Date.now();

        pipUpgradeProcess.stdout.on('data', (data) => {
            const output = data.toString();
            pipUpgradeOutput += output;
            const lines = output.split('\n');
            for (const line of lines) {
                if (line.trim()) {
                    const now = Date.now();
                    if (now - lastPipUpgradeTime > 500) {
                        progress?.(`Upgrading pip: ${line.trim()}`);
                        lastPipUpgradeTime = now;
                    }
                }
            }
        });

        pipUpgradeProcess.stderr.on('data', (data) => {
            const output = data.toString();
            pipUpgradeOutput += output;
            console.error(`[pip upgrade] Error output: ${output}`);
        });

        await new Promise<void>((resolve) => {
            pipUpgradeProcess.on('close', (code) => {
                if (code === 0) {
                    console.log(`[pip upgrade] Pip upgrade completed successfully`);
                    progress?.(`Pip upgrade completed successfully`);
                } else {
                    console.warn(`[pip upgrade] Pip upgrade failed with exit code: ${code}`);
                    console.warn(`[pip upgrade] Output: ${pipUpgradeOutput}`);
                    if (pipUpgradeOutput.includes('Access is denied') || pipUpgradeOutput.includes('Permission denied')) {
                        console.warn(`[pip upgrade] Permissions error detected. Consider running VS Code as Administrator or checking permissions for ${venvPath} and C:\\Users\\${process.env.USERNAME}\\AppData\\Local\\Temp`);
                        progress?.(`Pip upgrade failed due to permissions. Continuing with existing pip version.`);
                    } else {
                        console.warn(`[pip upgrade] Non-permissions error during pip upgrade. Continuing with existing pip version.`);
                        progress?.(`Pip upgrade failed, continuing with existing pip`);
                    }
                }
                resolve(); // Always continue, as pip upgrade failure is non-critical
            });

            pipUpgradeProcess.on('error', (error) => {
                console.error(`[pip upgrade] Process error: ${error.message}`);
                if (error.message.includes('EPERM') || error.message.includes('EACCES') || error.message.includes('Access is denied')) {
                    console.warn(`[pip upgrade] Permissions error detected: ${error.message}. Consider running VS Code as Administrator or checking permissions for ${venvPath}.`);
                    progress?.(`Pip upgrade error due to permissions, continuing with existing pip`);
                } else {
                    console.warn(`[pip upgrade] Non-permissions process error: ${error.message}. Continuing with existing pip version.`);
                    progress?.(`Pip upgrade error, continuing with existing pip`);
                }
                resolve(); // Always continue
            });
        });

        if (pipUpgradeOutput) console.log(`[pip upgrade] Output: ${pipUpgradeOutput}`);

        progress?.(`Installing all packages from wheel repository...`);
        console.log(`[Setup Virtual Environment] Installing wheels from ${tempWheelRepoPath}`);

        const wheelFolder = path.join(tempWheelRepoPath, branch);

        const pipInstallArgs = [
            'install',
            '--no-index',
            '--find-links', wheelFolder,
            ...fs.readdirSync(wheelFolder)
                .filter(f => f.endsWith('.whl'))
                .map(f => path.join(wheelFolder, f))
        ];

        console.log(`[pip install] Using pip executable: ${pipPath}`);
        console.log(`[pip install] Command: ${pipPath} ${pipInstallArgs.join(' ')}`);

        const pipInstallProcess = spawn(pipPath, pipInstallArgs);

        let pipInstallOutput = '';
        let lastPipInstallTime = Date.now();

        pipInstallProcess.stdout.on('data', (data) => {
            const output = data.toString();
            pipInstallOutput += output;
            const lines = output.split('\n');
            for (const line of lines) {
                if (line.trim()) {
                    const now = Date.now();
                    if (now - lastPipInstallTime > 500) {
                        progress?.(`Installing: ${line.trim()}`);
                        lastPipInstallTime = now;
                    }
                }
            }
        });

        pipInstallProcess.stderr.on('data', (data) => {
            const output = data.toString();
            pipInstallOutput += output;
            const lines = output.split('\n');
            for (const line of lines) {
                if (line.trim()) {
                    const now = Date.now();
                    if (now - lastPipInstallTime > 500) {
                        progress?.(`Installing: ${line.trim()}`);
                        lastPipInstallTime = now;
                    }
                }
            }
            console.error(`[pip install] Error output: ${output}`);
        });

        await new Promise<void>((resolve, reject) => {
            pipInstallProcess.on('close', (code) => {
                if (code === 0) {
                    console.log(`[pip install] Package installation completed successfully`);
                    progress?.(`Package installation completed successfully`);
                    resolve();
                } else {
                    console.error(`[pip install] Package installation failed with exit code: ${code}`);
                    const errorMessage = `Package installation failed with code ${code}: ${pipInstallOutput}`;
                    reject(new Error(errorMessage));
                }
            });

            pipInstallProcess.on('error', (error) => {
                console.error(`[pip install] Process error: ${error.message}`);
                reject(new Error(`Package installation process error: ${error.message}`));
            });
        });

        if (pipInstallOutput) console.log(pipInstallOutput);

        // Clean up the temporary wheel repository
        await fs.promises.rm(tempWheelRepoPath, { recursive: true, force: true });

        progress?.(`Virtual environment setup completed at ${venvPath}`);
        return { venvPath, wheelsInstalled: true };
    } catch (error: any) {
        // Clean up temporary wheel repo on error
        if (fs.existsSync(tempWheelRepoPath)) {
            await fs.promises.rm(tempWheelRepoPath, { recursive: true, force: true }).catch(() => {});
        }
        console.error("[Setup Virtual Environment] Failed to setup environment:", error.message);
        throw new Error(`Failed to setup virtual environment: ${error.message}`);
    }
}
