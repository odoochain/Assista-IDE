/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/
import * as fs from 'fs';
import * as path from 'path';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

const WHEEL_REPO = 'https://github.com/CybrosysAssista/Odoo-Wheels.git';

type ProgressUpdate = {
	mainStep: string;                     // main step category
	subStep: string;                         // unique identifier for the step
	message: string;                      // human-readable message
	status?: "in-progress" | "done" | "error"; // optional state
	errorReason?: string | null;
	timestamp?: number;                   // optional time tracking
};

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

function mapGitError(
	errorOutput: string,
	branch: string,
	repoUrl: string,
	typeLabel: string
): { reason: string; message: string } {
	const lower = errorOutput.toLowerCase();

	// Branch / Repo issues
	if (lower.includes("couldn't find remote ref") || lower.includes("not found")) {
		return {
			reason: "branchNotFound",
			message: `The selected branch (“${branch}”) was not found in the ${typeLabel} repository.`
		};
	}

	if (lower.includes("repository not found") || lower.includes("404")) {
		return {
			reason: "repositoryNotFound",
			message: `Repository not found at ${repoUrl}. Please verify the URL.`
		};
	}

	if (lower.includes("empty repository")) {
		return {
			reason: "emptyRepository",
			message: `The ${typeLabel} repository is empty.`
		};
	}

	// Authentication issues
	if (lower.includes("permission denied (publickey)")) {
		return {
			reason: "sshPermissionDenied",
			message: `Authentication failed. Check your SSH keys or repository permissions.`
		};
	}

	if (lower.includes("authentication failed")) {
		return {
			reason: "authFailed",
			message: `Authentication failed. Verify your username and password/token.`
		};
	}

	// Network issues
	if (lower.includes("could not resolve host")) {
		return {
			reason: "hostResolutionFailed",
			message: `Network error: Unable to resolve ${repoUrl}. Check your internet connection.`
		};
	}

	if (lower.includes("operation timed out") || lower.includes("connection timed out")) {
		return {
			reason: "connectionTimeout",
			message: `Connection timed out while accessing ${repoUrl}. Please try again later.`
		};
	}

	if (lower.includes("ssl certificate problem")) {
		return {
			reason: "sslVerificationFailed",
			message: `SSL verification failed. Check your system’s certificate configuration.`
		};
	}

	// Local system issues
	if (lower.includes("no space left on device")) {
		return {
			reason: "noDiskSpace",
			message: `Clone failed: Insufficient disk space.`
		};
	}

	if (lower.includes("permission denied")) {
		return {
			reason: "writePermissionDenied",
			message: `Clone failed: Insufficient permissions to write to the ${typeLabel} path.`
		};
	}

	if (lower.includes("already exists") || lower.includes("is not an empty directory")) {
		return {
			reason: "targetNotEmpty",
			message: `Clone failed: Target folder is not empty. Please choose a different location.`
		};
	}

	// Generic fallback
	return {
		reason: "unexpectedError",
		message: `Clone failed due to an unexpected error. Please try again.`
	};
}

/**
 * Execute git clone with progress reporting
 */
async function cloneWithProgress(
	repoUrl: string,
	targetPath: string,
	branch: string,
	progress?: (update: ProgressUpdate) => void,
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

		progress?.({
			mainStep: "setup_venv",
			subStep: "wheel-cloning",
			message: `Starting ${typeLabel} clone (branch: ${branch})...`,
			status: "in-progress",
			timestamp: Date.now(),
		});

		const gitProcess = spawn('git', cloneArgs);
		let errorOutput = '';
		let lastProgressTime = Date.now();

		// --- Timeout setup ---
		const timeout = setTimeout(() => {
			if (!gitProcess.killed) {
				gitProcess.kill('SIGKILL');
				const timeoutMessage = `${typeLabel} clone timed out after 2 minutes.`;
				console.error(`[${typeLabel}] ${timeoutMessage}`);
				reject(new Error(timeoutMessage));
			}
		}, 2 * 60 * 1000); // 2 minutes

		gitProcess.stderr.on('data', (data) => {
			const output = data.toString();
			errorOutput += output;

			const lines = output.split('\n');
			for (const line of lines) {
				if (line.includes('Cloning into')) {
					progress?.({
						mainStep: "setup_venv",
						subStep: "wheel-cloning",
						message: `Initializing ${typeLabel} clone...`,
						status: "in-progress",
						timestamp: Date.now(),
					});
				} else if (line.includes('remote:')) {
					const match = line.match(/remote:\s*(.+)/);
					if (match) {
						const now = Date.now();
						if (now - lastProgressTime > 500) {
							progress?.({
								mainStep: "setup_venv",
								subStep: "wheel-cloning",
								message: `${typeLabel}: ${match[1].trim()}`,
								status: "in-progress",
								timestamp: Date.now(),
							});
							lastProgressTime = now;
						}
					}
				} else if (line.includes('Receiving objects:')) {
					const match = line.match(/Receiving objects:\s*(\d+)%/);
					if (match) {
						progress?.({
							mainStep: "setup_venv",
							subStep: "wheel-cloning",
							message: `Downloading ${typeLabel}: ${match[1]}%`,
							status: "in-progress",
							timestamp: Date.now(),
						});
					}
				} else if (line.includes('Resolving deltas:')) {
					const match = line.match(/Resolving deltas:\s*(\d+)%/);
					if (match) {
						progress?.({
							mainStep: "setup_venv",
							subStep: "wheel-cloning",
							message: `Processing ${typeLabel}: ${match[1]}%`,
							status: "in-progress",
							timestamp: Date.now(),
						});
					}
				}
			}
		});

		gitProcess.on('close', (code) => {
			clearTimeout(timeout); // Clear timeout on process completion
			if (code === 0) {
				console.log(`[${typeLabel}] Clone completed successfully`);
				progress?.({
					mainStep: "setup_venv",
					subStep: "wheel-cloning",
					message: `${typeLabel} clone completed successfully`,
					status: "done",
					timestamp: Date.now(),
				});
				resolve();
			} else {
				console.error(`[${typeLabel}] Clone failed with exit code:`, code);
				console.error(`[${typeLabel}] Error output:`, errorOutput);
				const cleanError = mapGitError(errorOutput, branch, repoUrl, typeLabel);
				const err: any = new Error(cleanError.message);
				err.reason = cleanError.reason;
				reject(err);
			}
		});

		gitProcess.on('error', (error) => {
			clearTimeout(timeout); // Clear timeout on error
			console.error(`[${typeLabel}] Process error:`, error.message);

			let cleanMessage: string;

			if (error.message.includes("ENOENT")) {
				cleanMessage = `Git is not installed or not found in the system PATH. Please install Git and try again.`;
			} else if (error.message.toLowerCase().includes("eacces")) {
				cleanMessage = `Permission denied while trying to execute Git. Please check your permissions.`;
			} else {
				cleanMessage = `An unexpected error occurred while running Git for ${typeLabel}.`;
			}

			reject(new Error(cleanMessage));
		});
	});
}


/**
 * Setup virtual environment for Odoo version using Git clone
 */
export async function setupVirtualEnvironment(
	odooVersion: string,
	targetPath: string,
	progress?: (update: ProgressUpdate) => void,
	pythonPath?: string
): Promise<string> {
	console.log(`[Setup Virtual Environment] Starting setup for Odoo ${odooVersion}${pythonPath ? ` with Python ${pythonPath}` : ''}`);
	console.log(`[Setup Virtual Environment] Target path:`, targetPath);

	const venvPath = path.join(targetPath, "venv");

	const tempWheelRepoPath = path.join(targetPath, 'temp-wheel-repo');

	progress?.({
		mainStep: "setup_venv",
		subStep: "venv_creation",
		message: `Creating virtual environment at ${venvPath}`,
		status: "in-progress",
		timestamp: Date.now(),
	});

	try {
		const { stdout, stderr } = await execAsync(`"${pythonPath}" -m venv "${venvPath}"`);

		if (stdout) console.log(stdout);
		if (stderr) console.error(stderr);

		progress?.({
			mainStep: "setup_venv",
			subStep: "venv_creation",
			message: `Created virtual environment created at ${venvPath}`,
			status: "done",
			timestamp: Date.now(),
		});
	} catch (error: any) {
		console.error("[Setup Virtual Environment] Failed to create virtual environment:", error.message);
		throw new Error(`Failed to create virtual environment: ${error.message}`);
	}

	try {

		// Determine the appropriate branch for the Odoo version
		let branch: string;
		try {
			progress?.({
				mainStep: "setup_venv",
				subStep: "branch_selection",
				message: `initializing branch selection for Odoo ${odooVersion}...`,
				status: "in-progress",
				timestamp: Date.now(),
			});

			const { stdout: verOut, stderr: verErr } = await execAsync(`"${pythonPath}" --version`);
			const versionOutput = verOut || verErr; // some pythons print to stderr
			const match = versionOutput.match(/Python\s+(\d+\.\d+)/);
			const pythonVersion = match ? match[1] : "unknown";

			console.log(`[Setup Virtual Environment] Detected Python version: ${pythonVersion}`);

			branch = getWheelsBranch(odooVersion, pythonVersion);

			const os = process.platform;
			const isMacOS = os === 'darwin';
			const osInfo = isMacOS ? ' (macOS)' : ' (Linux)';
			console.log(`[Setup Virtual Environment] Selected branch:`, branch, osInfo);

			progress?.({
				mainStep: "setup_venv",
				subStep: "branch_selection",
				message: `Branch has been selected successfully`,
				status: "done",
				timestamp: Date.now(),
			});
		} catch (error) {
			console.error(`[Setup Virtual Environment] Branch selection failed:`, error);
			const os = process.platform;
			const isMacOS = os === 'darwin';
			const osInfo = isMacOS ? ' (macOS)' : ' (Linux)';

			throw new Error(
				`Wheel repository not available for Odoo version ${odooVersion}${osInfo}. Available: 14.0-16.0, 17.0 (py3.10/3.12), 18.0 (py3.10/3.12)`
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
		progress?.({
			mainStep: "setup_venv",
			subStep: "wheel-cloning",
			message: `Cloning wheel repository for Odoo ${odooVersion}...`,
			status: "in-progress",
			timestamp: Date.now(),
		});

		await cloneWithProgress(WHEEL_REPO, tempWheelRepoPath, branch, progress, 'wheels');

		// Upgrade pip to the latest version
		progress?.({
			mainStep: "setup_venv",
			subStep: "pip-upgrade",
			message: `Upgrading pip to the latest version`,
			status: "in-progress",
			timestamp: Date.now(),
		});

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
						progress?.({
							mainStep: "setup_venv",
							subStep: "pip-upgrade",
							message: `Upgrading pip: ${line.trim()}`,
							status: "in-progress",
							timestamp: Date.now(),
						});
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
					progress?.({
						mainStep: "setup_venv",
						subStep: "pip-upgrade",
						message: `Pip upgrade completed successfully`,
						status: "done",
						timestamp: Date.now(),
					});
				} else {
					console.warn(`[pip upgrade] Pip upgrade failed with exit code: ${code}`);
					console.warn(`[pip upgrade] Output: ${pipUpgradeOutput}`);
					if (pipUpgradeOutput.includes('Access is denied') || pipUpgradeOutput.includes('Permission denied')) {
						console.warn(`[pip upgrade] Permissions error detected. Consider running VS Code as Administrator or checking permissions for ${venvPath} and C:\\Users\\${process.env.USERNAME}\\AppData\\Local\\Temp`);
						progress?.({
							mainStep: "setup_venv",
							subStep: "pip-upgrade",
							message: `Pip upgrade failed due to permissions. Continuing with existing pip version.`,
							status: "done",
							timestamp: Date.now(),
						});
					} else {
						console.warn(`[pip upgrade] Non-permissions error during pip upgrade. Continuing with existing pip version.`);
						progress?.({
							mainStep: "setup_venv",
							subStep: "pip-upgrade",
							message: `Pip upgrade failed, continuing with existing pip`,
							status: "done",
							timestamp: Date.now(),
						});
					}
				}
				resolve(); // Always continue, as pip upgrade failure is non-critical
			});

			pipUpgradeProcess.on('error', (error) => {
				console.error(`[pip upgrade] Process error: ${error.message}`);
				if (error.message.includes('EPERM') || error.message.includes('EACCES') || error.message.includes('Access is denied')) {
					console.warn(`[pip upgrade] Permissions error detected: ${error.message}. Consider running VS Code as Administrator or checking permissions for ${venvPath}.`);
					progress?.({
						mainStep: "setup_venv",
						subStep: "pip-upgrade",
						message: `Pip upgrade error due to permissions, continuing with existing pip`,
						status: "done",
						timestamp: Date.now(),
					});
				} else {
					console.warn(`[pip upgrade] Non-permissions process error: ${error.message}. Continuing with existing pip version.`);
					progress?.({
						mainStep: "setup_venv",
						subStep: "pip-upgrade",
						message: `Pip upgrade error, continuing with existing pip`,
						status: "done",
						timestamp: Date.now(),
					});
				}
				resolve(); // Always continue
			});
		});

		if (pipUpgradeOutput) console.log(`[pip upgrade] Output: ${pipUpgradeOutput}`);

		progress?.({
			mainStep: "setup_venv",
			subStep: "wheel-installation",
			message: `Installing all packages from wheel repository...`,
			status: "in-progress",
			timestamp: Date.now(),
		});
		console.log(`[Setup Virtual Environment] Installing wheels from ${tempWheelRepoPath}`);

		const wheelFolder = path.join(tempWheelRepoPath, branch);

		const wheelFiles = fs.readdirSync(wheelFolder).filter(f => f.endsWith('.whl'));

		if (wheelFiles.length === 0) {
			throw new Error(`No wheel files found in ${wheelFolder}`);
		}

		for (const wheelFile of wheelFiles) {
			setTimeout(() => { }, 500);
			const wheelPath = path.join(wheelFolder, wheelFile);

			const match = wheelFile.match(/^([^-]+)-([^-]+)-.*\.whl$/);
			const pkgName = match ? match[1] : wheelFile;
			const pkgVersion = match ? match[2] : '';

			// Progress before starting this wheel
			progress?.({
				mainStep: "setup_venv",
				subStep: "wheel-installation",
				message: `Installing ${pkgName} ${pkgVersion}...`,
				status: "in-progress",
				timestamp: Date.now(),
			});

			const pipArgs = [
				'install',
				'--no-index',
				'--find-links', wheelFolder,
				wheelPath
			];

			console.log(`[pip install] Installing: ${wheelFile}`);
			console.log(`[pip install] Command: ${pipPath} ${pipArgs.join(' ')}`);

			await new Promise<void>((resolve, reject) => {
				const pipProc = spawn(pipPath, pipArgs);

				let lastUpdate = Date.now();

				pipProc.stdout.on('data', (data) => {
					const lines = data.toString().split('\n').filter(Boolean);
					for (const line of lines) {
						const now = Date.now();
						if (now - lastUpdate > 300) { // throttle updates
							progress?.({
								mainStep: "setup_venv",
								subStep: "wheel-installation",
								message: `Installing ${pkgName} ${pkgVersion}: ${line.trim()}`,
								status: "in-progress",
								timestamp: Date.now(),
							});
							lastUpdate = now;
						}
					}
				});

				pipProc.stderr.on('data', (data) => {
					const lines = data.toString().split('\n').filter(Boolean);
					for (const line of lines) {
						const now = Date.now();
						if (now - lastUpdate > 300) {
							progress?.({
								mainStep: "setup_venv",
								subStep: "wheel-installation",
								message: `Installing ${pkgName} ${pkgVersion}: ${line.trim()}`,
								status: "in-progress",
								timestamp: Date.now(),
							});
							lastUpdate = now;
						}
					}
					console.error(`[pip install] Error: ${data.toString().trim()}`);
				});

				pipProc.on('close', (code) => {
					if (code === 0) {
						progress?.({
							mainStep: "setup_venv",
							subStep: "wheel-installation",
							message: `${pkgName} ${pkgVersion} installed`,
							status: "done",
							timestamp: Date.now(),
						});
						resolve();
					} else {
						reject(new Error(`Failed to install ${wheelFile}: exit code ${code}`));
					}
				});

				pipProc.on('error', (err) => {
					console.error(`[pip install] Process error: ${err.message}`);

					reject(new Error(`Pip installation process error: ${err.message}`));
				});
			});
		}

		// Cleanup temporary wheel repository
		await fs.promises.rm(tempWheelRepoPath, { recursive: true, force: true });

		progress?.({
			mainStep: "setup_venv",
			subStep: "pip-install",
			message: `Virtual environment setup completed successfully`,
			status: "done",
			timestamp: Date.now(),
		});

		return venvPath;

	} catch (error: any) {
		// Clean up temporary wheel repo on error
		if (fs.existsSync(tempWheelRepoPath)) {
			await fs.promises.rm(tempWheelRepoPath, { recursive: true, force: true }).catch(() => { });
		}

		progress?.({
			mainStep: "setup_venv",
			subStep: "pip-install",
			message: error.message,
			status: "error",
			errorReason: error.reason,
			timestamp: Date.now(),
		});

		console.error("[Setup Virtual Environment] Failed to setup environment:", error.message);
		throw new Error(`Failed to setup virtual environment: ${error.message}`);
	}
}
