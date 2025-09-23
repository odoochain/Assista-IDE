/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { validatedIpcMain } from '../../base/parts/ipc/electron-main/ipcMain.js';
import * as cp from 'child_process';
import * as os from 'os';
import { ipcMain, clipboard } from 'electron';
import { setupVirtualEnvironment } from './setupVirtualEnvironment.js';




// --- Assista: Utility for cloning with progress ---
async function cloneWithProgress(
	repoUrl: string,
	targetPath: string,
	branch: string,
	progress?: (message: string) => void,
	type: 'venv' | 'odoo' = 'venv',
	timeoutMs?: number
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

		const typeLabel = type === 'venv' ? 'Odoo venv' : 'Odoo source code';
		const fullCommand = `git ${cloneArgs.join(' ')}`;

		console.log(`[${typeLabel}] Executing command:`, fullCommand);
		console.log(`[${typeLabel}] Target path:`, targetPath);
		console.log(`[${typeLabel}] Repository:`, repoUrl);
		console.log(`[${typeLabel}] Branch:`, branch);

		if (progress) progress(`Starting ${typeLabel} clone (branch: ${branch})...`);

		const gitProcess = spawn('git', cloneArgs);
		let errorOutput = '';
		let lastProgressTime = Date.now();
		let isResolved = false;

		// Set up timeout if specified
		let timeoutId: ReturnType<typeof setTimeout> | undefined;
		if (timeoutMs) {
			timeoutId = setTimeout(() => {
				if (!isResolved) {
					console.log(`[${typeLabel}] Timeout reached, killing git process`);
					isResolved = true;
					gitProcess.kill('SIGTERM');
					const timeoutError = `Installation timed out. Please check your internet connection and try again`;
					console.error(`[${typeLabel}] ${timeoutError}`);
					reject(new Error(timeoutError));
				}
			}, timeoutMs);
		}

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
			if (timeoutId) clearTimeout(timeoutId);

			if (isResolved) return; // Already handled by timeout

			if (code === 0) {
				console.log(`[${typeLabel}] Clone completed successfully`);
				if (progress) progress(`${typeLabel} clone completed successfully`);
				isResolved = true;
				resolve();
			} else {
				console.error(`[${typeLabel}] Clone failed with exit code:`, code);
				console.error(`[${typeLabel}] Error output:`, errorOutput);
				isResolved = true;
				reject(new Error(`Git clone failed with code ${code}: ${errorOutput}`));
			}
		});

		gitProcess.on('error', (error) => {
			if (timeoutId) clearTimeout(timeoutId);
			if (isResolved) return;

			console.error(`[${typeLabel}] Process error:`, error.message);
			isResolved = true;
			reject(new Error(`Git clone process error: ${error.message}`));
		});
	});
}

validatedIpcMain.handle('vscode:assistaGetGitExists', async () => {
	const gitCheck = spawnSync('git', ['--version']);

	console.log(`  [Assista] spawnSync result:`);
	console.log(`  status: ${gitCheck.status}`);

	if (gitCheck.error) {
		console.log(`[Assista] Git check failed due to error`);
		return false;
	}

	if (gitCheck.status !== 0) {
		console.log(`[Assista] Git process exited with non-zero status`);
		return false;
	}

	console.log(`[Assista] Git found: ${gitCheck.stdout.toString().trim()}`);
	return true;
});


validatedIpcMain.handle('vscode:assistaGetPythonData', async () => {
	const isWindows = os.platform() === 'win32';
	const pythonVersions: { path: string; version: string }[] = [];

	const pythonNames = ['python', 'python3', 'python3.8', 'python3.9', 'python3.10', 'python3.11', 'python3.12', 'python3.13'];

	const getPythonVersion = (pythonPath: string) => {
		try {
			const versionOutput = cp.execSync(`"${pythonPath}" --version`, { encoding: 'utf8', timeout: 5000 }).trim();
			const match = versionOutput.match(/Python (\d+\.\d+\.\d+)/);
			return match ? match[1] : null;
		} catch {
			return null;
		}
	};

	// Check executables by name
	for (const name of pythonNames) {
		try {
			const pythonPath = isWindows
				? cp.execSync(`where ${name}`, { encoding: 'utf8', timeout: 5000 }).trim().split('\n')[0]
				: cp.execSync(`which ${name}`, { encoding: 'utf8', timeout: 5000 }).trim();

			if (pythonPath && fs.existsSync(pythonPath)) {
				const version = getPythonVersion(pythonPath);
				if (version && !pythonVersions.some(pv => pv.path === pythonPath)) {
					pythonVersions.push({ path: pythonPath, version });
				}
			}
		} catch { }
	}

	// Common paths
	const homeDir = os.homedir();
	let commonPaths = [];

	if (isWindows) {
		const username = os.userInfo().username;
		const versions = ['38', '39', '310', '311', '312', '313'];

		commonPaths = [
			...versions.map(v => `C:\\Python${v}\\python.exe`),
			...versions.map(v => `C:\\Program Files\\Python${v}\\python.exe`),
			...versions.map(v => `C:\\Users\\${username}\\AppData\\Local\\Programs\\Python\\Python${v}\\python.exe`),
			`C:\\Users\\${username}\\AppData\\Local\\Microsoft\\WindowsApps\\python.exe`,
			'C:\\Anaconda3\\python.exe',
			`C:\\Users\\${username}\\Anaconda3\\python.exe`,
			'C:\\Miniconda3\\python.exe',
			`C:\\Users\\${username}\\Miniconda3\\python.exe`
		];
	} else {
		const versions = ['3.8', '3.10', '3.12'];
		const isMac = os.platform() === 'darwin';
		const pyenvPaths = [];

		try {
			const pyenvRoot = path.join(homeDir, '.pyenv', 'versions');
			if (fs.existsSync(pyenvRoot)) {
				const dirs = fs.readdirSync(pyenvRoot);
				for (const dir of dirs) {
					if (versions.some(v => dir.startsWith(v))) {
						const candidate = path.join(pyenvRoot, dir, 'bin', 'python');
						if (fs.existsSync(candidate)) pyenvPaths.push(candidate);
					}
				}
			}
		} catch { }

		commonPaths = [
			'/usr/bin/python3',
			...versions.map(v => `/usr/bin/python${v}`),
			'/usr/local/bin/python3',
			...versions.map(v => `/usr/local/bin/python${v}`),
			...(isMac ? [
				'/opt/homebrew/bin/python3',
				'/usr/local/bin/python3',
				'/opt/homebrew/opt/python@3.11/bin/python3',
				'/opt/homebrew/opt/python@3.12/bin/python3'
			] : []),
			`${homeDir}/anaconda3/bin/python`,
			`${homeDir}/miniconda3/bin/python`,
			`${homeDir}/.pyenv/shims/python3`,
			...pyenvPaths
		];
	}

	for (const pythonPath of commonPaths) {
		if (fs.existsSync(pythonPath)) {
			const version = getPythonVersion(pythonPath);
			if (version && !pythonVersions.some(pv => pv.path === pythonPath)) {
				pythonVersions.push({ path: pythonPath, version });
			}
		}
	}

	// Sort descending by version
	pythonVersions.sort((a, b) => {
		const aV = a.version.split('.').map(Number);
		const bV = b.version.split('.').map(Number);
		for (let i = 0; i < Math.max(aV.length, bV.length); i++) {
			const diff = (bV[i] || 0) - (aV[i] || 0);
			if (diff !== 0) return diff;
		}
		return 0;
	});

	console.log('[Assista] Found Python versions:', pythonVersions);
	return pythonVersions;
});


// --- Assista: Odoo Source Code Download Handler ---
validatedIpcMain.handle('vscode:assistaDownloadOdooSource', async (event, { version, targetPath }) => {
	if (!version || !targetPath) {
		return { success: false, error: 'Odoo version and path are required.' };
	}

	const gitCheck = spawnSync('git', ['--version']);
	if (gitCheck.error || gitCheck.status !== 0) {
		console.log(`[Assista] Git not found on system`);
		return { success: false, error: 'Git is not installed or not found in PATH. Please install Git and try again.' };
	}

	// Check if the user-selected path exists (not joined with version yet)
	console.log(`[Assista] Checking if user-selected path exists: ${targetPath}`);
	if (!fs.existsSync(targetPath)) {
		console.log(`[Assista] User-selected path does not exist: ${targetPath}`);
		return { success: false, error: `Target path does not exist: ${targetPath}` };
	} else {
		console.log(`[Assista] User-selected path exists: ${targetPath}`);
	}

	// Now join with version to form the final clone path
	const versionPath = path.join(targetPath, version);
	if (fs.existsSync(versionPath)) {
		console.log(`[Assista] Version path exists (will overwrite): ${versionPath}`);
		// For now, always overwrite. You can add prompt logic if needed.
		await fs.promises.rm(versionPath, { recursive: true, force: true });
	} else {
		console.log(`[Assista] Version path does not exist: ${versionPath}`);
	}

	const repoUrl = 'https://github.com/odoo/odoo.git';

	console.log(`[Assista] Starting git clone for Odoo version: ${version}`);
	console.log(`[Assista] Target path: ${versionPath}`);
	console.log(`[Assista] Repository URL: ${repoUrl}`);

	try {
		// Set up timeout for 2 minutes (120000 milliseconds)
		const timeoutDuration = 120000; // 2 minutes
		const timeoutPromise = new Promise<never>((_, reject) => {
			setTimeout(() => {
				reject(new Error('Download timed out. Please check your internet connection and try again'));
			}, timeoutDuration);
		});

		await Promise.race([
			new Promise((resolve, reject) => {
				// Use spawn instead of exec for live output
				const gitProcess = spawn('git', [
					'clone',
					'--depth', '1',
					'--branch', version,
					repoUrl,
					versionPath
				], {
					stdio: ['ignore', 'pipe', 'pipe']
				});

				console.log(`[Assista] Git process started with PID: ${gitProcess.pid}`);

				// Capture live stdout output
				gitProcess.stdout.on('data', (data) => {
					const output = data.toString();
					console.log(`[Assista] Git stdout: ${output.trim()}`);
					// Send live output to frontend
					event.sender.send('vscode:assistaDownloadProgress', {
						type: 'progress',
						data: output,
						stream: 'stdout'
					});
				});

				// Capture live stderr output
				gitProcess.stderr.on('data', (data) => {
					const output = data.toString();
					console.log(`[Assista] Git stderr: ${output.trim()}`);
					// Send live output to frontend
					event.sender.send('vscode:assistaDownloadProgress', {
						type: 'progress',
						data: output,
						stream: 'stderr'
					});
				});

				// Handle process completion
				gitProcess.on('close', (code) => {
					console.log(`[Assista] Git process completed with exit code: ${code}`);
					if (code === 0) {
						console.log(`[Assista] Git clone successful for version: ${version}`);
						resolve('Git clone completed successfully');
					} else {
						console.log(`[Assista] Git clone failed with exit code: ${code}`);
						reject(new Error(`Git clone failed with code ${code}`));
					}
				});

				// Handle process errors
				gitProcess.on('error', (error) => {
					console.log(`[Assista] Git process error: ${error.message}`);
					reject(error);
				});

				// Store gitProcess reference for timeout handling
				(globalThis as any).currentGitProcess = gitProcess;
			}),
			timeoutPromise.then(() => {
				// Kill the git process when timeout occurs
				const gitProcess = (globalThis as any).currentGitProcess;
				if (gitProcess) {
					console.log(`[Assista] Timeout reached, killing git process with PID: ${gitProcess.pid}`);
					gitProcess.kill('SIGTERM');
					(globalThis as any).currentGitProcess = null;
				}
				throw new Error('Download timeout: The Odoo source code download took more than 2 minutes. Please check your internet connection and try again.');
			})
		]);

		console.log(`[Assista] Git clone operation completed successfully`);
		return { success: true, path: versionPath };
	} catch (error) {
		console.log(`[Assista] Git clone operation failed: ${error.toString()}`);
		return { success: false, error: error.toString() };
	}
});

// --- Assista: Venv Installation Handler ---
validatedIpcMain.handle('vscode:assistaInstallVenv', async (event, { odooVersion, pythonVersion, projectPath, hostOS }) => {
	console.log(`[Assista] Install venv IPC call received`);
	console.log(`[Assista] Odoo version: ${odooVersion}`);
	console.log(`[Assista] Python version: ${pythonVersion}`);
	console.log(`[Assista] Project path: ${projectPath}`);

	let branch = '';
	if (hostOS === 'linux') {
		branch = ["18.0", "17.0"].includes(odooVersion) ? `${odooVersion}-py${pythonVersion}` : '14-16-py3.8'
	}
	else if (hostOS == 'mac') {
		branch = pythonVersion === "3.10" ? '14-18-py3.10-macos' : '15-18-py3.12-macos'
	}
	else {
		branch = pythonVersion === "3.10" ? '14-18-py3.10-windows' : '18.0-py3.12-windows'
	}

	const repoUrl = 'https://github.com/CybrosysAssista/Odoo-venv.git';
	const tempDir = path.join(projectPath, '.venv-tmp');

	// Clean up tempDir if it exists
	if (fs.existsSync(tempDir)) {
		console.log(`[Assista] Removing existing temp directory: ${tempDir}`);
		await fs.promises.rm(tempDir, { recursive: true, force: true });
	}

	console.log(`[Assista] Cloning branch ${branch} into temp directory: ${tempDir}`);
	const gitCloneCmd = `git clone --branch ${branch} ${repoUrl} "${tempDir}"`;
	console.log(`⚠️[Assista] Git clone command for venv: ${gitCloneCmd}`);

	try {
		// Use the new utility for progress with built-in timeout (2 minutes)
		await cloneWithProgress(
			repoUrl,
			tempDir,
			branch,
			(message) => {
				console.log(`[Venv Installer Progress] ${message}`);
				event.sender.send('vscode:assistaVenvInstallProgress', {
					type: 'progress',
					data: message,
					stream: 'progress'
				});
			},
			'venv',
			120000 // 2 minutes timeout
		);

		event.sender.send('vscode:assistaVenvInstallProgress', {
			type: 'progress',
			data: 'Moving venv files...',
			stream: 'info'
		});

		try {
			const files = await fs.promises.readdir(tempDir);
			for (const file of files) {
				if (file === '.git') continue;
				const src = path.join(tempDir, file);
				const dest = path.join(projectPath, file);
				await fs.promises.rm(dest, { recursive: true, force: true }).catch(() => { });
				await fs.promises.rename(src, dest);
				// Emit progress for each file moved
				event.sender.send('vscode:assistaVenvInstallProgress', {
					type: 'progress',
					data: `Moved ${file}`,
					stream: 'info'
				});
			}
			await fs.promises.rm(tempDir, { recursive: true, force: true });
			event.sender.send('vscode:assistaVenvInstallProgress', {
				type: 'progress',
				data: 'Venv install complete!',
				stream: 'info'
			});
			return { success: true, path: projectPath };
		} catch (moveErr) {
			console.log(`[Assista] Error moving venv files: ${moveErr}`);
			throw new Error(moveErr.toString());
		}
	} catch (error) {
		console.log(`[Assista] Git clone operation failed: ${error.toString()}`);
		// Send error message to frontend before throwing
		event.sender.send('vscode:assistaVenvInstallProgress', {
			type: 'error',
			data: error.toString(),
			stream: 'error'
		});
		return { success: false, error: error.toString() };
	}
});



ipcMain.handle(
	'vscode:assistaVenvInstall',
	async (
		_event,
		folder: string,
		pythonPath: string,
		odooVersion: string
	) => {
		try {
			console.log('[Assista] IPC request received for venv install');
			console.log('[Assista] Params:', { folder, pythonPath, odooVersion });

			const venvPath = await setupVirtualEnvironment(
				odooVersion,
				folder,
				(msg) => {
					// Progress callback → send to renderer
					console.log('[Assista][Progress]', msg);
					_event.sender.send('vscode:assistaVenvInstall:progress', msg);
				},
				pythonPath
			);

			console.log('[Assista] Virtual environment setup complete at', venvPath);
			return { success: true, venvPath };
		} catch (error: any) {
			console.error('[Assista] Virtual environment setup failed', error.message);
			return { success: false, error: error.message };
		}
	}
);

ipcMain.handle(
	'vscode:copyCommandToClipboard',
	async (
		_event,
		data: string
	) => {
		try {
			clipboard.writeText(data);
			return true;
		} catch (err) {
			console.error('Clipboard write failed in main process:', err);
			return false;
		}
	}
);
