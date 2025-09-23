/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../base/common/lifecycle.js';
import { IWorkbenchThemeService } from '../../services/themes/common/workbenchThemeService.js';
import { IInstantiationService } from '../../../platform/instantiation/common/instantiation.js';
import { IFileDialogService } from '../../../platform/dialogs/common/dialogs.js';
import { IHostService } from '../../services/host/browser/host.js';
import { IWorkspaceContextService, WorkbenchState } from '../../../platform/workspace/common/workspace.js';
import { IEditorService } from '../../services/editor/common/editorService.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../platform/storage/common/storage.js';
import { registerWorkbenchContribution2, WorkbenchPhase, IWorkbenchContribution } from '../../common/contributions.js';
import { URI } from '../../../base/common/uri.js';
import { VSBuffer } from '../../../base/common/buffer.js';
import { IFileService, ICreateFileOptions } from '../../../platform/files/common/files.js';
import { AssistaSvgUtils } from './assista-modal-resources/assistaModalSvgUtils.js';
import { AssistaComponents } from './assista-modal-resources/assistaModalComponents.js';
import { AssistaModalStyles } from './assista-modal-resources/assistaModalStyles.js';
import { isWindows, isMacintosh } from '../../../base/common/platform.js';

type ProgressUpdate = {
	mainStep: string;
	subStep: string;
	message: string;
	status?: "in-progress" | "done" | "error";
	errorReason?: string | null;
	timestamp?: number;
};

// @ts-ignore
declare const window: any;

// User-scope storage helpers for welcome theme selection
function setWelcomeThemeSelected(storage: IStorageService | null, value: string) {
	// StorageScope.APPLICATION + StorageTarget.USER ensures user-scoped persistence
	storage?.store('assista.welcomethemeselected', value, StorageScope.APPLICATION, StorageTarget.USER);
}
function getWelcomeThemeSelected(storage: IStorageService | null): string | null {
	return storage?.get('assista.welcomethemeselected', StorageScope.APPLICATION) ?? null;
}

console.log('[Assista DEBUG] Page refreshed or loaded');

// Add this helper function at the top of the class (after getMinimalErrorMessage)
function addTooltipOnOverflow(input: HTMLInputElement) {
	function isInputOverflowing(input: HTMLInputElement) {
		const span = document.createElement('span');
		span.style.visibility = 'hidden';
		span.style.position = 'absolute';
		span.style.whiteSpace = 'pre';
		span.style.font = window.getComputedStyle(input).font;
		span.textContent = input.value;
		document.body.appendChild(span);
		const textWidth = span.offsetWidth;
		document.body.removeChild(span);
		return textWidth > input.offsetWidth;
	}
	input.addEventListener('mouseenter', function () {
		if (isInputOverflowing(input)) {
			input.title = input.value;
		} else {
			input.removeAttribute('title');
		}
	});
	input.addEventListener('mouseleave', function () {
		input.removeAttribute('title');
	});
	input.addEventListener('input', function () {
		input.removeAttribute('title');
	});
}

class AssistaSettingsOverlayService extends Disposable {
	private overlayElement: HTMLElement | null = null;
	public step: number = 0; // 0: welcome, 1: open/clone
	private selectedTheme: string | null = null;
	private themeImages = AssistaSvgUtils.getAllThemeImages();
	private themeService: IWorkbenchThemeService | null = null;
	private debugMode: boolean = false;
	private debugLogs: string[] = [];
	private fileDialogService: IFileDialogService | null = null;
	private hostService: IHostService | null = null;
	private storageService: IStorageService | null = null;
	private pendingFolderUri: any = null; // Store selected folder URI
	private totalSubsteps: number = 4;
	private odooProjectVersion: string | null = null;
	private hostOS: 'windows' | 'macos' | 'linux' = isWindows ? 'windows' : isMacintosh ? 'macos' : 'linux';
	private odooSupportedVersion: string[] = ["19.0", "18.0", "17.0", "16.0", "15.0", "14.0", "13.0", "12.0", "11.0", "10.0", "9.0"]
	private venvSupportedOdooVersion: string[] = ["19.0", "18.0", "17.0", "16.0", "15.0", "14.0"]
	private confData: { db_user: string; db_password: string; xmlrpc_port: string; addons_path: string; conf_required: boolean } = {
		db_user: '',
		db_password: '',
		xmlrpc_port: '',
		addons_path: '',
		conf_required: false
	};

	private pythonVersionMap = {
		macos: {
			'19.0': [], // No macOS branches for 19.0 yet
			'18.0': ['3.12', '3.10'],
			'17.0': ['3.12', '3.10'],
			'16.0': ['3.12', '3.10', '3.8'],
			'15.0': ['3.12', '3.10', '3.8'],
			'14.0': ['3.10', '3.8'],
		},
		linux: {
			'19.0': ['3.13', '3.12', '3.10'],
			'18.0': ['3.12', '3.10'],
			'17.0': ['3.12', '3.10'],
			'16.0': ['3.12', '3.10', '3.8'],
			'15.0': ['3.12', '3.10', '3.8'],
			'14.0': ['3.10', '3.8'],
		},
		windows: {
			'19.0': [], // No Windows branches for 19.0 yet
			'18.0': ['3.12', '3.10'],
			'17.0': ['3.12', '3.10'],
			'16.0': ['3.12', '3.10', '3.8'],
			'15.0': ['3.12', '3.10', '3.8'],
			'14.0': ['3.10', '3.8'],
		}
	};

	private debuggerConfig: { pythonPath: string; odooBinPath: string; confPath: string } = { pythonPath: '', odooBinPath: '', confPath: '' };
	private debugger_required: boolean = false;


	private venvInstallData: { odoo_version: string; python_version: string; python_path: string; venv_required: boolean } = {
		odoo_version: '',
		python_version: '',
		python_path: '',
		venv_required: false
	};

	private step3Substep: number = 0; // 0: conf, 1: venv, 2: debugger, 3: all set

	// Theme mapping for the available themes
	private readonly themeMapping: { [key: string]: string } = {
		'Assista Light': 'assista-light-theme',
		'Assista Dark': 'assista-dark-theme',
		'Assista Midnight': 'assista-midnight',
	};

	private async getGitExists(): Promise<boolean> {
		console.warn('[Assista] Checking if Git exists...');

		try {
			const response = await (window.vscode?.ipcRenderer?.invoke?.('vscode:assistaGetGitExists'));

			console.warn('[Assista] Git check response:', response);

			// Defensive type check
			if (typeof response === 'boolean') {
				console.warn(` [Assista] Git exists: ${response}`);
				return response;
			} else {
				console.warn(' [Assista] Invalid Git check response type:', typeof response, response);
				return false;
			}
		} catch (error) {
			console.warn('[Assista] Error while checking Git:', error);
			return false;
		}
	}

	private getFilteredPythonPaths(
		availablePython: { path: string; version: string }[]
	): Record<string, { display: string; version: string }> {

		const result: Record<string, { display: string; version: string }> = {};

		availablePython.forEach(pv => {
			// Check if this version is supported (match major.minor only)
			result[pv.path] = {
				display: `Python${pv.version} (${pv.path})`,
				version: pv.version
			};
		});

		return result;
	}

	private normalizePythonPaths(
		pythonDict: Record<string, { display: string; version: string }>
	): Record<string, string> {
		const result: Record<string, string> = {};

		Object.entries(pythonDict).forEach(([path, data]) => {
			result[data.display] = path;
		});

		return result;
	}



	// Debug methods
	public debugLog(message: string, data?: any): void {
		const timestamp = new Date().toISOString();
		const logEntry = `[${timestamp}] ${message}`;
		this.debugLogs.push(logEntry);

		if (this.debugMode) {
			console.log(`[Assista Debug] ${logEntry}`, data || '');
		}
	}

	private debugError(message: string, error?: any): void {
		const timestamp = new Date().toISOString();
		const logEntry = `[${timestamp}] ERROR: ${message}`;
		this.debugLogs.push(logEntry);

		if (this.debugMode) {
			console.error(`[Assista Debug] ${logEntry}`, error || '');
		}
	}

	private debugWarn(message: string, data?: any): void {
		const timestamp = new Date().toISOString();
		const logEntry = `[${timestamp}] WARN: ${message}`;
		this.debugLogs.push(logEntry);

		if (this.debugMode) {
			console.warn(`[Assista Debug] ${logEntry}`, data || '');
		}
	}

	public enableDebugMode(): void {
		this.debugMode = true;
		this.debugLog('Debug mode enabled');
	}

	public disableDebugMode(): void {
		this.debugMode = false;
		this.debugLog('Debug mode disabled');
	}

	public getDebugLogs(): string[] {
		return [...this.debugLogs];
	}

	public clearDebugLogs(): void {
		this.debugLogs = [];
		this.debugLog('Debug logs cleared');
	}

	public getDebugInfo(): any {
		return {
			step: this.step,
			selectedTheme: this.selectedTheme,
			themeServiceAvailable: !!this.themeService,
			overlayVisible: !!this.overlayElement,
			debugMode: this.debugMode,
			logCount: this.debugLogs.length,
			timestamp: new Date().toISOString()
		};
	}

	public async debugThemeService(): Promise<any> {
		try {
			const themeService = await this.getThemeService();
			const currentTheme = themeService.getColorTheme();
			const availableThemes = await themeService.getColorThemes();

			return {
				currentTheme: {
					id: currentTheme.id,
					label: currentTheme.label,
					settingsId: currentTheme.settingsId,
					type: currentTheme.type
				},
				availableThemesCount: availableThemes.length,
				availableThemes: availableThemes.map(theme => ({
					id: theme.id,
					label: theme.label,
					settingsId: theme.settingsId,
					type: theme.type
				})),
				themeMapping: this.themeMapping
			};
		} catch (error) {
			this.debugError('Failed to get theme service debug info', error);
			return { error: error.message };
		}
	}

	constructor(@IInstantiationService private readonly instantiationService: IInstantiationService | null = null, @IStorageService storageService: IStorageService | null = null) {
		super();
		this.storageService = storageService;
	}

	private async getThemeService(): Promise<IWorkbenchThemeService> {
		this.debugLog('Getting theme service');
		if (!this.themeService) {
			if (!this.instantiationService) {
				this.debugError('InstantiationService not available');
				throw new Error('InstantiationService not available');
			}
			this.debugLog('Creating theme service via instantiation service');
			this.themeService = this.instantiationService.invokeFunction(accessor => accessor.get(IWorkbenchThemeService));
			this.debugLog('Theme service created successfully');
		}
		return this.themeService;
	}

	private async getFileDialogService(): Promise<IFileDialogService> {
		this.debugLog('Getting file dialog service');
		if (!this.fileDialogService) {
			if (!this.instantiationService) {
				this.debugError('InstantiationService not available');
				throw new Error('InstantiationService not available');
			}
			this.debugLog('Creating file dialog service via instantiation service');
			try {
				// Attempt to retrieve the service via dependency injection
				this.fileDialogService = this.instantiationService.invokeFunction(accessor => {
					this.debugLog('Inside invokeFunction, getting IFileDialogService');
					try {
						const service = accessor.get(IFileDialogService);
						this.debugLog('IFileDialogService retrieved', { serviceAvailable: !!service });
						if (!service) {
							throw new Error('IFileDialogService is null or undefined');
						}
						return service;
					} catch (accessorError) {
						this.debugError('Failed to get IFileDialogService from accessor', accessorError);
						throw accessorError;
					}
				});
				this.debugLog('File dialog service created successfully via invokeFunction');
			} catch (error) {
				this.debugError('Failed to create file dialog service via invokeFunction', error);
				// Fallback: try to access Electron dialog directly (cross-platform)
				try {
					this.debugLog('Trying direct Electron dialog access as fallback');
					const electron = require('electron');
					// Support both remote and direct dialog (Electron 14+)
					const dialog = (electron.remote && electron.remote.dialog) ? electron.remote.dialog : (electron.dialog ? electron.dialog : null);
					if (dialog) {
						this.fileDialogService = {
							showOpenDialog: async (options: any) => {
								this.debugLog('Using Electron dialog directly');
								const properties = ['openDirectory'];
								if (isMacintosh) {
									properties.push('treatPackageAsDirectory');
								}
								const result = await dialog.showOpenDialog({
									properties,
									title: options.title,
									buttonLabel: options.openLabel
								});
								if (!result.canceled && result.filePaths && result.filePaths.length > 0) {
									// Convert file paths to URIs
									return result.filePaths.map((path: string) => URI.file(path));
								}
								return undefined;
							}
						} as any as IFileDialogService;
						this.debugLog('Created mock file dialog service using Electron directly');
					} else {
						throw new Error('Electron dialog not available');
					}
				} catch (electronError) {
					this.debugError('Failed to create mock file dialog service using Electron', electronError);
					throw new Error('Failed to access file dialog service through all methods');
				}
			}
		}
		return this.fileDialogService!;
	}

	private async getHostService(): Promise<IHostService> {
		this.debugLog('Getting host service');
		if (!this.hostService) {
			if (!this.instantiationService) {
				this.debugError('InstantiationService not available');
				throw new Error('InstantiationService not available');
			}
			this.debugLog('Creating host service via instantiation service');
			this.hostService = this.instantiationService.invokeFunction(accessor => accessor.get(IHostService));
			this.debugLog('Host service created successfully');
		}
		return this.hostService;
	}

	private async applySelectedTheme(): Promise<void> {
		this.debugLog('Applying selected theme', { selectedTheme: this.selectedTheme });
		if (!this.selectedTheme) {
			this.debugWarn('No theme selected, skipping application');
			return;
		}

		try {
			const themeService = await this.getThemeService();
			const availableThemes = await themeService.getColorThemes();
			this.debugLog('Retrieved available themes', { count: availableThemes.length });

			// Find a theme that matches our selection
			const themeToApply = availableThemes.find(theme => {
				const themeName = theme.label.toLowerCase();
				const selectedThemeName = this.selectedTheme!.toLowerCase();

				// Try to match by name
				if (themeName.includes(selectedThemeName) || selectedThemeName.includes(themeName)) {
					this.debugLog('Found theme by name match', { themeName, selectedThemeName });
					return true;
				}

				// For specific theme names, try to find exact matches
				switch (this.selectedTheme) {
					case 'Dark':
						return themeName.includes('dark') && !themeName.includes('light') && !themeName.includes('solarized') && !themeName.includes('tokyo');
					case 'Light':
						return themeName.includes('light') && !themeName.includes('dark') && !themeName.includes('solarized') && !themeName.includes('tokyo');
					case 'Solarized Dark':
						return themeName.includes('solarized') && themeName.includes('dark');
					case 'Solarized Light':
						return themeName.includes('solarized') && themeName.includes('light');
					case 'Tokyo Night':
						return themeName.includes('tokyo') && themeName.includes('night') && !themeName.includes('light');
					case 'Tokyo Night Light':
						return themeName.includes('tokyo') && themeName.includes('night') && themeName.includes('light');
					case 'Synth Wave \'84':
						return themeName.includes('synth') || themeName.includes('wave');
					case 'Quiet Light':
						return themeName.includes('quiet') && themeName.includes('light');
				}

				return false;
			});

			if (themeToApply) {
				this.debugLog('Applying matched theme', {
					themeId: themeToApply.id,
					themeLabel: themeToApply.label,
					themeSettingsId: themeToApply.settingsId
				});
				await themeService.setColorTheme(themeToApply, 'auto');
				this.debugLog('Theme applied successfully', { themeLabel: themeToApply.label });
				// Persist user-scoped welcome theme after successful apply
				if (this.selectedTheme) {
					setWelcomeThemeSelected(this.storageService, this.selectedTheme);
				}
			} else {
				this.debugWarn('No exact theme match found, trying fallback');
				// Fallback to default themes based on the mapping
				const themeType = this.themeMapping[this.selectedTheme];
				if (themeType) {
					this.debugLog('Using fallback theme type', { themeType, selectedTheme: this.selectedTheme });
					const defaultTheme = availableThemes.find(theme =>
						theme.id.includes(themeType) || theme.settingsId.includes(themeType)
					);
					if (defaultTheme) {
						this.debugLog('Applying fallback theme', {
							themeId: defaultTheme.id,
							themeLabel: defaultTheme.label
						});
						await themeService.setColorTheme(defaultTheme, 'auto');
						this.debugLog('Fallback theme applied successfully', { themeLabel: defaultTheme.label });
						// Persist user-scoped welcome theme after successful apply (fallback path)
						if (this.selectedTheme) {
							setWelcomeThemeSelected(this.storageService, this.selectedTheme);
						}
					} else {
						this.debugError('No fallback theme found', { themeType, availableThemes: availableThemes.map(t => t.label) });
					}
				} else {
					this.debugError('No theme mapping found for selected theme', { selectedTheme: this.selectedTheme });
				}
			}
		} catch (error) {
			this.debugError('Failed to apply theme', error);
		}
	}



	private setOnboardingCompleted() {
		if (this.storageService) {
			this.storageService.store('assista.onboardingCompleted', 'true', StorageScope.APPLICATION, StorageTarget.USER);
			this.debugLog('Onboarding marked as completed');
			console.log('[Assista] Onboarding marked as completed');
		}
	}

	private async openExistingProject(modal: HTMLElement): Promise<void> {
		this.debugLog('Opening existing project');
		try {
			const fileDialogService = await this.getFileDialogService();
			const result = await fileDialogService.showOpenDialog({
				canSelectFiles: false,
				canSelectFolders: true,
				canSelectMany: false,
				openLabel: 'Select Project Directory',
				title: 'Select Project Directory'
			});

			if (result && result.length > 0) {
				this.pendingFolderUri = result[0]; // Store the selected URI
				this.debugLog('Selected folder stored for later open', { path: this.pendingFolderUri.fsPath });
				this.step = 2;
				this.renderContent(modal);
			} else {
				this.debugLog('No folder selected');
			}
		} catch (error) {
			this.debugError('Failed to open existing project', error);
		}
	}

	async renderContent(modal: HTMLElement) {
		modal.classList.add('assista-welcome-step');
		// Remove logic that removes the class for other steps
		// Remove theme selection logic
		this.debugLog('Rendering modal content', { step: this.step });
		while (modal.firstChild) {
			modal.removeChild(modal.firstChild);
		}
		if (this.step === 0) {
			// Step 1: Welcome + Get Started

			// --- Insert Logo SVG above the title (no innerHTML, use DOM nodes) ---
			const logoContainer = document.createElement('div');
			logoContainer.style.display = 'flex';
			logoContainer.style.justifyContent = 'center';
			logoContainer.style.alignItems = 'center';
			logoContainer.style.marginBottom = '1.7rem';
			logoContainer.style.marginTop = '1rem';

			const svg = AssistaSvgUtils.getAssistaLogoSvgElement();

			logoContainer.appendChild(svg);
			modal.appendChild(logoContainer);

			const titleRow = document.createElement('div');
			titleRow.style.display = 'flex';
			titleRow.style.justifyContent = 'center';
			titleRow.style.alignItems = 'center';
			titleRow.style.gap = '0.5rem';
			titleRow.style.marginBottom = '1.1rem';
			titleRow.style.marginTop = '0.3rem';
			titleRow.style.fontSize = '1.6rem';
			titleRow.style.fontWeight = '600';
			titleRow.style.color = '#fff';
			modal.appendChild(titleRow);

			const welcomeSpan = document.createElement('span');
			welcomeSpan.textContent = 'Welcome to';
			welcomeSpan.style.color = '#b7b7b7';
			welcomeSpan.style.fontWeight = '400';
			welcomeSpan.style.fontSize = '1.15rem';
			welcomeSpan.style.letterSpacing = '0.01em';
			welcomeSpan.style.fontFamily = 'inherit';

			const assistaSpan = AssistaComponents.createAssistaSpan()

			// Optionally, for a more blocky look, use a custom font or SVG, but here we use monospace and spacing.
			titleRow.appendChild(welcomeSpan);
			titleRow.appendChild(assistaSpan);
			modal.appendChild(titleRow);

			// Add subtitle below the title with dynamic typing animation and blinking cursor
			const subtitle = AssistaComponents.createTypingSubtitle('Your new command center for Odoo development');
			subtitle.style.color = '#b7b7b7';
			subtitle.style.fontSize = '1.02rem';
			subtitle.style.fontWeight = '400';
			subtitle.style.textAlign = 'center';
			subtitle.style.marginBottom = '0.7rem';
			subtitle.style.marginTop = '0.2rem';
			modal.appendChild(subtitle);

			const btnGroup = document.createElement('div');
			btnGroup.className = 'assista-btn-group';
			btnGroup.style.setProperty('margin-top', '0.7rem', 'important');
			btnGroup.style.setProperty('margin-bottom', '2.0rem', 'important');

			const getStartedBtn = document.createElement('button');
			getStartedBtn.className = 'assista-text-arrow-btn';
			getStartedBtn.style.marginTop = '2rem';
			getStartedBtn.onclick = (e) => {
				e.stopPropagation();
				this.setOnboardingCompleted();
				this.step = 1;
				this.renderContent(modal);
			};

			const btnText = document.createElement('span');
			btnText.textContent = 'Get Started';
			btnText.style.marginLeft = '28px';
			getStartedBtn.appendChild(btnText);

			const btnIcon = document.createElement('span');
			btnIcon.className = 'codicon codicon-chevron-right';
			getStartedBtn.appendChild(btnIcon);


			btnGroup.appendChild(getStartedBtn);
			modal.appendChild(btnGroup);

			const dots = this.createProgressDots(0, 2);
			modal.appendChild(dots);
		} else if (this.step === 1) {

			let gitExists = await this.getGitExists();
			// Step 2: Open Existing Project or Download Odoo Source Code

			// --- Move Back button to top left ---
			const backBtn = AssistaComponents.createBackButton((e) => {
				e.stopPropagation();
				this.step = 0;
				this.renderContent(modal);
			});
			modal.appendChild(backBtn);

			// --- Add Back button to bottom right ---
			const backBtnBottom = AssistaComponents.createSkipButton((e) => {
				e.stopPropagation();
				this.hide();
			}, 'Skip');
			modal.appendChild(backBtnBottom);

			// Add SVG container above the title
			const svgContainer = AssistaComponents.createSvgContainer(this.themeImages.projectIcon, 'Project Icon');
			modal.appendChild(svgContainer);

			const title = document.createElement('span');
			title.className = 'assista-title';
			title.textContent = 'Time to link your Odoo project';
			modal.appendChild(title);

			const subtitle = AssistaComponents.createTypingSubtitle('Or start something fresh');
			modal.appendChild(subtitle);

			const gitWarningMsg = document.createElement('span');
			gitWarningMsg.style.display = 'flex';
			gitWarningMsg.style.alignItems = 'center';
			gitWarningMsg.style.gap = '4px';
			gitWarningMsg.style.marginTop = '4px';
			gitWarningMsg.style.fontFamily = "'Ubuntu Sans', sans-serif";

			// Create codicon element
			const warningIcon = document.createElement('span');
			warningIcon.className = 'codicon codicon-warning';
			warningIcon.style.color = '#FFD700';       // Yellow color
			warningIcon.style.fontSize = '14px';
			gitWarningMsg.appendChild(warningIcon);

			// Create text element
			const warningText = document.createElement('span');
			warningText.textContent = 'Git not found. Install Git to enable source download and Odoo venv setup.';
			warningText.style.color = '#888888';
			warningText.style.fontSize = '14px';
			gitWarningMsg.appendChild(warningText);

			const btnGroup = document.createElement('div');
			btnGroup.className = 'assista-btn-group';
			btnGroup.style.display = 'flex';
			btnGroup.style.flexDirection = 'column'; // Arrange buttons in a column
			btnGroup.style.gap = '1.1rem';
			btnGroup.style.alignItems = 'center';
			btnGroup.style.justifyContent = 'center';
			btnGroup.style.width = '100%';

			// --- Remove Back button from btnGroup ---
			// (No longer add backBtn to btnGroup)

			// Open Existing Project button second
			const existingBtn = document.createElement('button');
			existingBtn.className = 'assista-btn get-started-btn';
			existingBtn.textContent = 'Open Existing Project';
			existingBtn.style.width = '300px'; // Set width
			existingBtn.style.setProperty('padding', '10px 0', 'important'); // Add vertical padding with !important
			existingBtn.style.setProperty('border', '1px solid #E3B2B3', 'important');
			existingBtn.style.setProperty('border-radius', '0.75rem', 'important'); // Set border radius
			existingBtn.style.setProperty('font-family', "'Ubuntu Sans', sans-serif", 'important');
			existingBtn.style.setProperty('font-weight', '600', 'important');
			existingBtn.onclick = async (e) => {
				e.stopPropagation();
				await this.openExistingProject(modal);
			};

			// Download Odoo Source Code button last
			const downloadBtn = document.createElement('button');
			downloadBtn.className = 'assista-secondary-btn assista-btn-same-size';
			const btnText = document.createElement('span');
			btnText.className = 'btn-text';
			btnText.textContent = 'Download Odoo';
			downloadBtn.appendChild(btnText);
			downloadBtn.style.width = '300px'; // Set width
			downloadBtn.style.setProperty('padding', '10px 0', 'important'); // Add vertical padding with !important
			downloadBtn.style.setProperty('border', '1px solid #E3B2B3', 'important');
			downloadBtn.style.setProperty('height', 'auto', 'important'); // Override fixed height to allow padding to work (matches Open Existing Project)
			downloadBtn.style.setProperty('font-family', "'Ubuntu Sans', sans-serif", 'important');
			btnText.style.setProperty('font-family', "'Ubuntu Sans', sans-serif", 'important');
			downloadBtn.onclick = async (e) => {
				if (!gitExists) {
					btnGroup.appendChild(gitWarningMsg);
					downloadBtn.style.borderColor = '#FFD700'; // Yellow border
					gitWarningMsg.classList.add('assista-span-jump');
					setTimeout(() => {
						gitWarningMsg.classList.remove('assista-span-jump');
						downloadBtn.style.borderColor = ''; // Reset to default
					}, 5000); // 5 seconds
					return;
				}

				e.stopPropagation();
				// Hide both buttons

				downloadBtn.style.display = 'none';
				existingBtn.style.display = 'none';
				backBtnBottom.style.display = 'none'; // Hide the Skip button when download fields are shown
				svgContainer.style.display = 'none'; // Hide the SVG container

				// --- Insert SVG above the title ---
				const newSvgContainer = AssistaComponents.createSvgContainer(this.themeImages.downloadOdooIcon, 'Download Odoo Icon');
				newSvgContainer.className = 'assista-download-svg-container';

				// Insert the SVG above the title
				if (title.parentNode) {
					title.parentNode.insertBefore(newSvgContainer, title);
				}

				// Change the title to 'Start something fresh' and hide the subtitle
				title.textContent = 'Download Odoo Source Code';
				subtitle.style.display = 'none';

				// Remove any previous error message

				// Create the main inputRow (vertical flex)
				const inputRow = document.createElement('div');
				inputRow.style.display = 'flex';
				inputRow.style.flexDirection = 'column';
				inputRow.style.gap = '0.6rem';
				inputRow.style.alignItems = 'center';
				inputRow.style.width = '100%';

				// Create the version select with floating label
				const odooVersions = {
					'Odoo 19': '19.0',
					'Odoo 18': '18.0',
					'Odoo 17': '17.0',
					'Odoo 16': '16.0',
					'Odoo 15': '15.0',
					'Odoo 14': '14.0',
					'Odoo 13': '13.0',
					'Odoo 12': '12.0',
					'Odoo 11': '11.0',
					'Odoo 10': '10.0',
					'Odoo 9': '9.0',
					'Odoo 8': '8.0'
				};

				const versionFloatingLabelDiv = AssistaComponents.createFloatingLabelField({
					type: 'select',
					id: 'assista-odoo-version-select',
					label: 'Odoo Version',
					options: odooVersions,
					required: true
				});
				const versionSelect = versionFloatingLabelDiv.querySelector('select')!;

				// For the pathInput:
				const floatingLabelDiv = AssistaComponents.createFloatingLabelField({
					type: 'input',
					id: 'assista-odoo-path-input',
					label: 'Destination Folder',
					inputType: 'text',
					required: true
				});
				const pathInput = floatingLabelDiv.querySelector('input')!;
				pathInput.style.width = '87%';
				// Ensure no placeholder is set to avoid duplicate label
				pathInput.removeAttribute('placeholder');
				addTooltipOnOverflow(pathInput);

				pathInput.addEventListener('blur', () => {
					if (pathInput.value) {
						floatingLabelDiv.classList.add('has-value');
					} else {
						floatingLabelDiv.classList.remove('has-value');
					}
				});

				// Also listen for input events to update the floating label
				pathInput.addEventListener('input', () => {
					if (pathInput.value) {
						floatingLabelDiv.classList.add('has-value');
					} else {
						floatingLabelDiv.classList.remove('has-value');
					}
				});

				// For the selectBtn (Browse...):
				const selectBtn = AssistaComponents.createBrowseButton(async (ev) => {
					ev.stopPropagation();
					// Use file dialog service to select folder
					try {
						const fileDialogService = await this.getFileDialogService();
						const result = await fileDialogService.showOpenDialog({
							canSelectFiles: false,
							canSelectFolders: true,
							canSelectMany: false,
							title: 'Select Destination Folder',
							openLabel: 'Select Folder'
						});
						if (result && result.length > 0) {
							pathInput.value = result[0].fsPath || result[0].path || '';
							// Update the floating label immediately
							if (pathInput.value) {
								floatingLabelDiv.classList.add('has-value');
							} else {
								floatingLabelDiv.classList.remove('has-value');
							}
							pathInput.dispatchEvent(new Event('input', { bubbles: true }));
						}
					} catch (err) {
						console.error('Failed to open folder dialog:', err);
					}
				});

				// Create the inputAdornmentRow (relative, contains input and button)
				const inputAdornmentRow = AssistaComponents.createInputAdornmentRow([floatingLabelDiv, selectBtn]);

				// Append versionSelect, inputAdornmentRow, and actionRow to inputRow

				inputRow.appendChild(versionFloatingLabelDiv);
				inputRow.appendChild(inputAdornmentRow);

				// Action buttons row
				const actionRow = document.createElement('div');
				actionRow.style.display = 'flex';
				actionRow.style.justifyContent = 'space-between';
				actionRow.style.marginTop = '30px';
				actionRow.style.width = '350px'; // Match input width
				actionRow.style.gap = '0.7rem'; // Optional, for spacing between buttons
				actionRow.style.alignItems = 'flex-start'; // Prevent buttons from stretching to match each other's height

				const cancelBtn = AssistaComponents.createSecondaryButton((ev) => {
					ev.stopPropagation();
					// Remove the SVG logo if present (handle both old and new SVG containers)
					const svgLogo = modal.querySelector('svg[viewBox="0 0 62 62"]');
					if (svgLogo && svgLogo.parentElement) {
						const svgContainer = svgLogo.parentElement;
						if (svgContainer.parentElement) {
							svgContainer.parentElement.removeChild(svgContainer);
						}
					}
					// Also remove the new SVG container created by AssistaComponents
					const newSvgContainer = modal.querySelector('.assista-download-svg-container');
					if (newSvgContainer && newSvgContainer.parentElement) {
						newSvgContainer.parentElement.removeChild(newSvgContainer);
					}
					// Remove the input UI and show both buttons again
					inputRow.remove();
					downloadBtn.style.display = '';
					existingBtn.style.display = '';
					backBtnBottom.style.display = ''; // Show the Skip button again
					// Restore the title and subtitle
					title.textContent = 'Time to link your Odoo project ';
					title.style.display = '';
					subtitle.style.display = '';
					svgContainer.style.display = '';
					// Remove error message if present
				}, 'Cancel');

				const confirmBtn = AssistaComponents.createPrimaryButton(async (ev) => {
					ev.stopPropagation();
					// Remove any previous error message (already removed)

					// Remove any existing progress bar before creating a new one
					const oldProgressContainer = inputRow.querySelector('.assista-progress-container');
					if (oldProgressContainer) {
						oldProgressContainer.remove();
					}

					// Remove any previous progress listener before adding a new one
					if (window.assistaDownloadProgressListener) {
						window.vscode?.ipcRenderer?.removeListener?.('vscode:assistaDownloadProgress', window.assistaDownloadProgressListener);
						window.assistaDownloadProgressListener = null;
					}

					// Error highlighting for empty fields
					let allFilled = true;
					if (!versionSelect.value) {
						versionFloatingLabelDiv.classList.add('assista-input-underline-error');
						allFilled = false;
					} else {
						versionFloatingLabelDiv.classList.remove('assista-input-underline-error');
					}
					if (!pathInput.value) {
						floatingLabelDiv.classList.add('assista-input-underline-error');
						allFilled = false;
					} else {
						floatingLabelDiv.classList.remove('assista-input-underline-error');
					}
					// If not all filled, do not proceed
					if (!allFilled) {
						return;
					}

					// Remove error class on user input/select
					versionSelect.addEventListener('change', () => {
						if (versionSelect.value) versionFloatingLabelDiv.classList.remove('assista-input-underline-error');
					});
					pathInput.addEventListener('input', () => {
						if (pathInput.value) floatingLabelDiv.classList.remove('assista-input-underline-error');
					});

					// Show a simple progress indicator (optional: you can enhance this)
					confirmBtn.disabled = true;
					cancelBtn.disabled = true;
					backBtn.disabled = true;
					existingBtn.disabled = true;
					confirmBtn.textContent = 'Downloading';
					const version = versionSelect.value;
					const targetPath = pathInput.value;

					console.log(`[Assista Frontend] Starting download for version: ${version}`);
					console.log(`[Assista Frontend] Target path: ${targetPath}`);

					// Create progress display container
					const progressContainer = document.createElement('div');
					progressContainer.className = 'assista-progress-container';
					progressContainer.style.marginTop = '0.7rem';
					progressContainer.style.padding = '0.7rem';
					// progressContainer.style.backgroundColor = 'var(--vscode-editorWidget-background)';
					// progressContainer.style.border = '1px solid var(--vscode-editorWidget-border)';
					progressContainer.style.borderRadius = '4px';
					progressContainer.style.textAlign = 'center';
					progressContainer.style.width = '350px';
					progressContainer.style.margin = '0 auto';
					progressContainer.style.overflow = 'hidden';

					// Progress bar container
					const progressBarContainer = document.createElement('div');
					progressBarContainer.style.width = '350px';
					progressBarContainer.style.height = '8px';
					progressBarContainer.style.backgroundColor = 'black';
					progressBarContainer.style.borderRadius = '4px';
					progressBarContainer.style.overflow = 'hidden';
					progressBarContainer.style.marginBottom = '0.5rem';

					// Progress bar
					const progressBar = document.createElement('div');
					progressBar.style.width = '0%';
					progressBar.style.height = '100%';
					progressBar.style.backgroundColor = '#d09c9e'; // Standard VS Code blue
					progressBar.style.transition = 'width 0.3s ease';
					progressBar.style.borderRadius = '0'; // Remove rounded corners on the progress bar itself
					progressBarContainer.appendChild(progressBar);

					// Progress text
					const progressText = document.createElement('div');
					progressText.style.fontSize = '0.9rem';
					progressText.style.color = 'var(--vscode-editor-foreground)';
					progressText.style.marginBottom = '0.3rem';
					progressText.textContent = 'Starting download...';

					// Status text
					const statusText = document.createElement('div');
					statusText.style.fontSize = '0.8rem';
					statusText.style.color = 'var(--vscode-descriptionForeground)';
					statusText.textContent = 'Initializing...';

					progressContainer.appendChild(progressText);
					progressContainer.appendChild(progressBarContainer);
					progressContainer.appendChild(statusText);
					inputRow.insertBefore(progressContainer, actionRow);

					// Test if progress bar can be updated
					console.log(`[Assista Frontend] Initial progress bar width: ${progressBar.style.width}`);
					setTimeout(() => {
						progressBar.style.width = '25%';
						console.log(`[Assista Frontend] Test progress bar width after 1s: ${progressBar.style.width}`);
					}, 1000);

					// Set up progress listener for live updates
					const progressListener = (event: any, data: any) => {
						console.log(`[Assista Frontend] Progress listener called with:`, data);
						if (data.type === 'progress') {
							console.log(`[Assista Frontend] Git ${data.stream}: ${data.data.trim()}`);

							const output = data.data;
							console.log(`[Assista Frontend] Raw output: "${output}"`);

							// Parse git clone output for progress
							if (output.includes('Cloning into')) {
								console.log(`[Assista Frontend] Detected: Cloning into`);
								progressText.textContent = 'Cloning repository...';
								statusText.textContent = 'Initializing clone...';
								progressBar.style.width = '5%';
							} else if (output.includes('remote: Enumerating objects')) {
								console.log(`[Assista Frontend] Detected: Enumerating objects`);
								progressText.textContent = 'Enumerating objects...';
								statusText.textContent = 'Counting repository objects...';
								progressBar.style.width = '15%';
							} else if (output.includes('remote: Counting objects')) {
								console.log(`[Assista Frontend] Detected: Counting objects`);
								// Extract percentage from "remote: Counting objects: 100% (12345/12345), done."
								const match = output.match(/remote: Counting objects: (\d+)%/);
								if (match) {
									const percent = parseInt(match[1]);
									console.log(`[Assista Frontend] Counting objects percent: ${percent}`);
									progressText.textContent = `Counting objects... ${percent}%`;
									statusText.textContent = 'Analyzing repository structure...';
									progressBar.style.width = `${15 + (percent * 0.15)}%`;
								}
							} else if (output.includes('remote: Compressing objects')) {
								console.log(`[Assista Frontend] Detected: Compressing objects`);
								// Extract percentage from "remote: Compressing objects: 100% (9876/9876), done."
								const match = output.match(/remote: Compressing objects: (\d+)%/);
								if (match) {
									const percent = parseInt(match[1]);
									console.log(`[Assista Frontend] Compressing objects percent: ${percent}`);
									progressText.textContent = `Compressing objects... ${percent}%`;
									statusText.textContent = 'Optimizing download size...';
									progressBar.style.width = `${30 + (percent * 0.2)}%`;
								}
							} else if (output.includes('Updating files')) {
								console.log(`[Assista Frontend] Detected: Updating files`);
								// Extract percentage from "Updating files: 50% (14249/28497)"
								const match = output.match(/Updating files:\s*(\d+)%/);
								if (match) {
									const percent = parseInt(match[1]);
									console.log(`[Assista Frontend] Updating files percent: ${percent}`);
									progressText.textContent = `Downloading files... ${percent}%`;
									statusText.textContent = 'Transferring repository data...';
									progressBar.style.width = `${50 + (percent * 0.4)}%`;
								}
							} else if (output.includes('Receiving objects')) {
								console.log(`[Assista Frontend] Detected: Receiving objects`);
								// Extract percentage from "Receiving objects: 100% (12345/12345), done."
								const match = output.match(/Receiving objects: (\d+)%/);
								if (match) {
									const percent = parseInt(match[1]);
									console.log(`[Assista Frontend] Receiving objects percent: ${percent}`);
									progressText.textContent = `Downloading files... ${percent}%`;
									statusText.textContent = 'Transferring repository data...';
									progressBar.style.width = `${50 + (percent * 0.4)}%`;
								}
							} else if (output.includes('Resolving deltas')) {
								console.log(`[Assista Frontend] Detected: Resolving deltas`);
								// Extract percentage from "Resolving deltas: 100% (8765/8765), done."
								const match = output.match(/Resolving deltas: (\d+)%/);
								if (match) {
									const percent = parseInt(match[1]);
									console.log(`[Assista Frontend] Resolving deltas percent: ${percent}`);
									progressText.textContent = `Resolving deltas... ${percent}%`;
									statusText.textContent = 'Finalizing repository...';
									progressBar.style.width = `${90 + (percent * 0.1)}%`;
								}
							} else if (output.includes('done.')) {
								console.log(`[Assista Frontend] Detected: done`);
								progressText.textContent = 'Finalizing...';
								statusText.textContent = 'Completing download...';
								progressBar.style.width = '95%';
							} else {
								console.log(`[Assista Frontend] No pattern matched for: "${output.trim()}"`);
							}

							console.log(`[Assista Frontend] Progress bar width: ${progressBar.style.width}`);
						}
					};

					// Listen for progress updates from main process
					console.log(`[Assista Frontend] Setting up progress listener...`);
					console.log(`[Assista Frontend] window.vscode:`, window.vscode);
					console.log(`[Assista Frontend] window.vscode?.ipcRenderer:`, window.vscode?.ipcRenderer);
					window.assistaDownloadProgressListener = progressListener;
					window.vscode?.ipcRenderer?.on?.('vscode:assistaDownloadProgress', progressListener);
					console.log(`[Assista Frontend] Progress listener setup complete`);

					try {
						// Use the Electron IPC bridge exposed as window.vscode.ipcRenderer
						const result = await (window.vscode?.ipcRenderer?.invoke?.('vscode:assistaDownloadOdooSource', { version, targetPath }));

						if (result && result.success) {
							console.log(`[Assista Frontend] Download completed successfully!`);
							console.log(`[Assista Frontend] Folder path: ${result.path}`);
							// Show completion in progress display
							progressText.textContent = 'Download completed successfully!';
							statusText.textContent = 'Ready to proceed';
							progressBar.style.width = '100%';
							progressBar.style.backgroundColor = '#52c41a'; // Green for success

							const folderPath = result.path;
							this.pendingFolderUri = URI.file(folderPath);

							// Add a delay to show completion message before moving to next step
							setTimeout(() => {
								this.step = 2;
								this.renderContent(modal);
							}, 2000); // Show completion message for 2 seconds
							// Do not open workspace or hide modal here
						} else {
							// Show error in progress display
							progressText.textContent = 'Download failed';
							statusText.textContent = result?.error || 'Unknown error';
							progressBar.style.backgroundColor = '#ff4d4f'; // Red for error
						}
					} catch (error) {
						// Show error in progress display
						progressText.textContent = 'Download failed';
						statusText.textContent = `Error: ${error}`;
						progressBar.style.backgroundColor = '#ff4d4f'; // Red for error
					} finally {
						// Remove progress listener
						window.vscode?.ipcRenderer?.removeListener?.('vscode:assistaDownloadProgress', progressListener);
						window.assistaDownloadProgressListener = null;
						console.log(`[Assista Frontend] Download operation finished, listener removed`);

						confirmBtn.disabled = false;
						cancelBtn.disabled = false;
						backBtn.disabled = false;
						existingBtn.disabled = false;
						confirmBtn.textContent = 'Download';
					}
				}, 'Download');

				actionRow.appendChild(cancelBtn);
				actionRow.appendChild(confirmBtn);
				inputRow.appendChild(actionRow);

				btnGroup.appendChild(inputRow);
			};


			btnGroup.appendChild(existingBtn);
			btnGroup.appendChild(downloadBtn);
			if (!gitExists) {
				btnGroup.appendChild(gitWarningMsg); // Only show warning if git is not found
			}
			modal.appendChild(btnGroup);


			const dots = this.createProgressDots(1, 2);
			modal.appendChild(dots);
		} else if (this.step === 2) {

			// Assume this is inside an async function

			let gitExists = await this.getGitExists();

			if (this.pendingFolderUri) {
				const fileService = this.instantiationService?.invokeFunction(accessor => accessor.get(IFileService));
				if (fileService) {
					const releaseUri = URI.joinPath(this.pendingFolderUri, 'odoo/release.py');
					try {
						const exists = await fileService.exists(releaseUri);
						if (exists) {
							const fileContent = await fileService.readFile(releaseUri);
							const contentStr = fileContent.value.toString();

							const versionInfoRegex = /version_info\s*=\s*\(([^)]*)\)/;
							const match = contentStr.match(versionInfoRegex);
							if (match) {
								const versionInfoTuple = match[1];
								const elements = versionInfoTuple.split(',').map(s => s.trim());
								const majorVersion = elements[0].replace(/['"]/g, '');
								this.odooProjectVersion = this.odooSupportedVersion.includes(majorVersion.concat(".0")) ? majorVersion.concat(".0") : null;
							}
						}
					} catch (err) {
						this.debugError('Failed to read odoo/release.py or check file existence', err);
					}
				}
			}

			// Now, build stepHandlers AFTER odooProjectVersion is set
			const steps: { [key: string]: (modal: HTMLElement) => void } = {
				'odoo-conf': (modal) => this.renderOdooConfStep(modal),
				'odoo-venv': (modal) => this.renderVenvInstallStep(modal),
				'odoo-debugger': (modal) => this.renderDebuggerStep(modal),
				'theme-selection': (modal) => this.renderThemeStep(modal),
				'final-configuation': (modal) => this.renderConfigurationStepV2(modal)
			};

			let stepHandlers: { [key: number]: (modal: HTMLElement) => void } = {};

			let idx = 0;
			for (const [key, value] of Object.entries(steps)) {
				if (key === 'theme-selection' && getWelcomeThemeSelected(this.storageService)) {
					continue;
				} else if (
					key === 'odoo-venv' &&
					this.odooProjectVersion &&
					!this.venvSupportedOdooVersion.includes(this.odooProjectVersion) &&
					!gitExists
				) {
					continue;
				} else {
					stepHandlers[idx++] = value;
				}
			}

			this.totalSubsteps = Object.keys(stepHandlers).length - 1;

			const handler = stepHandlers[this.step3Substep];
			if (handler) {
				handler(modal);
			}
		}

		// Add substep progression bar only for step 2 (configuration step)
		if (this.step === 2 && this.step3Substep < this.totalSubsteps) {
			const substepDots = this.createSubstepProgressDots(this.step3Substep, this.totalSubsteps);
			modal.appendChild(substepDots);
		}

		// At the end of each substep (1, 2, 3) except 0 and final, add Skip Odoo button
		if (this.step3Substep > 0 && this.step3Substep < this.totalSubsteps - 1) {
			const skipOdooBtn = AssistaComponents.createSkipButton((e) => {
				e.preventDefault();
				this.step3Substep = this.totalSubsteps;
				this.renderContent(modal);
			}, 'Skip All');
			modal.appendChild(skipOdooBtn);
		}
	}

	private createProgressDots(active: number, total: number): HTMLElement {
		const dots = document.createElement('div');
		dots.className = 'assista-progress-bar-dots';
		for (let i = 0; i < total; i++) {
			const dot = document.createElement('span');
			dot.className = 'assista-progress-dot' + (i === active ? ' active' : '');
			dots.appendChild(dot);
		}
		return dots;
	}

	private createSubstepProgressDots(active: number, total: number): HTMLElement {
		const dots = document.createElement('div');
		dots.className = 'assista-substep-progress-bar-dots';
		for (let i = 0; i < total; i++) {
			const dot = document.createElement('span');
			dot.className = 'assista-substep-progress-dot' + (i === active ? ' active' : '');
			dots.appendChild(dot);
		}
		return dots;
	}

	async show() {
		this.debugLog('Assista modal show() called');
		console.log('[Assista DEBUG] show() called');
		if (this.overlayElement) {
			this.debugWarn('Modal already visible, ignoring show() call');
			console.log('[Assista DEBUG] Modal already visible, ignoring show() call');
			return;
		}

		// Restore selected theme from storage if available
		if (this.storageService) {
			const onboardingCompleted = this.storageService.get('assista.onboardingCompleted', StorageScope.APPLICATION)
			if (!onboardingCompleted) {
				this.selectedTheme = "Assista Midnight";
			}
		}

		// Add Google Font link to head
		if (!document.getElementById('ubuntu-sans-font')) {
			const fontLink = document.createElement('link');
			fontLink.id = 'ubuntu-sans-font';
			fontLink.rel = 'stylesheet';
			fontLink.href = 'https://fonts.googleapis.com/css2?family=Ubuntu+Sans:ital,wght@0,100..800;1,100..800&display=swap';
			document.head.appendChild(fontLink);
		}

		AssistaModalStyles.injectStyle('assista-modal-style', 'assistaModalStyles');
		AssistaModalStyles.injectStyle('assista-assista-gradient-style', 'assistaGradientStyles');
		AssistaModalStyles.injectStyle('assista-secondary-button-style', 'assistaSecondaryButtonStyles');
		AssistaModalStyles.injectStyle('assista-floating-label-style', 'assistaFloatingLabelStyles');
		AssistaModalStyles.injectStyle('assista-underline-error-style', 'assistaUnderlineErrorStyles');
		AssistaModalStyles.injectStyle('assista-font-style', 'assistaFontStyles');
		AssistaModalStyles.injectStyle('assista-title-gradient-style', 'assistaTitleGradientStyles');
		AssistaModalStyles.injectStyle('assista-logo-float-style', 'assistaLogoFloatStyles');

		this.overlayElement = document.createElement('div');
		this.overlayElement.className = 'assista-modal-overlay';
		this.overlayElement.addEventListener('click', (e) => {
			if (e.target === this.overlayElement) {
				this.hide();
			}
		});

		const modal = document.createElement('div');
		modal.className = 'assista-modal assista-welcome-step';
		this.renderContent(modal);

		this.overlayElement.appendChild(modal);

		const tryAttach = () => {
			const workbench = document.querySelector('.monaco-workbench');
			if (workbench) {
				workbench.appendChild(this.overlayElement!);
				console.log('[Assista DEBUG] Modal attached to .monaco-workbench');
				// Remove immediate loading modal after successful attachment
				this.removePreWorkbenchModal();
			} else {
				console.log('[Assista DEBUG] .monaco-workbench not found, retrying in 50ms...');
				setTimeout(tryAttach, 50);
			}
		};

		tryAttach();
	}

	hide() {
		this.debugLog('Assista modal hide() called');
		if (this.overlayElement) {
			// Remove from the correct parent
			if (this.overlayElement.parentElement) {
				this.overlayElement.parentElement.removeChild(this.overlayElement);
			}
			this.overlayElement = null;
			this.debugLog('Modal hidden successfully');
		} else {
			this.debugWarn('Modal not visible, ignoring hide() call');
		}
	}

	private removePreWorkbenchModal(): void {
		const immediateModal = document.getElementById('assista-immediate-loading-modal');
		if (immediateModal) {
			immediateModal.remove();
		}
	}

	public checkAndShowModal(): void {
		const workbench = document.querySelector('.monaco-workbench');
		if (workbench) {
			// Workbench is ready, show the actual modal (immediate loading modal will be removed after attachment)
			this.show();
		} else {
			// Workbench not ready yet, check again in 50ms
			setTimeout(() => this.checkAndShowModal(), 50);
		}
	}

	toggle() {
		this.debugLog('Assista modal toggle() called');
		if (this.overlayElement) {
			this.hide();
		} else {
			this.show();
		}
	}

	// Place this new method inside the AssistaSettingsOverlayService class, near other render helpers
	private renderOdooConfStep(modal: HTMLElement): void {
		// Place SVG above the title
		const svgContainer = AssistaComponents.createSvgContainer(this.themeImages.odooConf, 'Odoo Conf');
		modal.appendChild(svgContainer);

		const title = document.createElement('span');
		title.className = 'assista-title';
		title.textContent = 'Create Odoo Configuration File';
		modal.appendChild(title);

		const subtitle = AssistaComponents.createSubtitle(`Step ${this.step3Substep + 1} of ${this.totalSubsteps}`);
		modal.appendChild(subtitle);

		// Check if odoo.conf already exists and show warning
		if (this.pendingFolderUri) {
			const fileService = this.instantiationService?.invokeFunction(accessor => accessor.get(IFileService));
			if (fileService) {
				const confUri = URI.joinPath(this.pendingFolderUri, 'odoo.conf');
				fileService.exists(confUri).then(exists => {
					if (exists) {
						const warningDiv = AssistaComponents.createWarningDiv(
							'An ',
							'odoo.conf',
							' file already exists in this project. It will be replaced with the new configuration.'
						);
						modal.insertBefore(warningDiv, subtitle.nextSibling);
					}
				}).catch(err => {
					this.debugError('Failed to check for existing odoo.conf', err);
				});
			}
		}

		const form = document.createElement('form');
		form.style.display = 'flex';
		form.style.flexDirection = 'column';
		form.style.gap = '1.2rem';
		form.style.alignItems = 'center';
		form.style.margin = '1.2rem 0';
		form.onsubmit = (e) => { e.preventDefault(); };

		const accessPortName = (this.odooProjectVersion && this.odooProjectVersion === '19.0')
			? 'HTTP Port'
			: 'XMLRPC Port';


		const fields = [
			{ key: 'db_user', label: 'Database User', type: 'text', placeholder: 'Database User' },
			{ key: 'db_password', label: 'Database Password', type: 'text', placeholder: 'Database Password' },
			{ key: 'xmlrpc_port', label: accessPortName, type: 'text', placeholder: 'XMLRPC Port' },
			{ key: 'addons_path', label: 'Addons Path (Optional)', type: 'text', placeholder: 'Addons Path (Optional)' }
		];

		const inputs: { [k: string]: HTMLInputElement } = {};
		fields.forEach(field => {
			const row = document.createElement('div');
			row.style.display = 'flex';
			row.style.flexDirection = 'column';
			row.style.width = '350px';

			if (field.key === 'addons_path') {
				// Use reusable floating label + browse button
				const floatingLabelDiv = AssistaComponents.createFloatingLabelField({
					type: 'input',
					id: 'assista-conf-addons-path',
					label: field.label,
					inputType: 'text',
					required: false,
					value: (this.confData[field.key as keyof typeof this.confData] as string) || ''
				});
				const input = floatingLabelDiv.querySelector('input')!;
				input.style.width = '87%';
				inputs[field.key] = input;
				addTooltipOnOverflow(input);

				const browseBtn = AssistaComponents.createBrowseButton(async (ev) => {
					ev.stopPropagation();
					try {
						const fileDialogService = await this.getFileDialogService();
						const result = await fileDialogService.showOpenDialog({
							canSelectFiles: false,
							canSelectFolders: true,
							canSelectMany: false,
							title: 'Select Addons Folder',
							openLabel: 'Select Folder',
							defaultUri: this.pendingFolderUri || undefined
						});
						if (result && result.length > 0) {
							input.value = result[0].fsPath || result[0].path || '';
							input.dispatchEvent(new Event('input', { bubbles: true }));
						} else {
							input.value = '';
							input.dispatchEvent(new Event('input', { bubbles: true }));
						}
					} catch (err) {
						input.value = '';
						input.dispatchEvent(new Event('input', { bubbles: true }));
						console.error('Failed to open folder dialog:', err);
					}
				});
				browseBtn.style.position = 'absolute';
				browseBtn.style.top = '50%';
				browseBtn.style.right = '5px';
				browseBtn.style.transform = 'translateY(-50%)';
				floatingLabelDiv.appendChild(browseBtn);
				row.appendChild(floatingLabelDiv);
			} else {
				const floatingLabelDiv = AssistaComponents.createFloatingLabelField({
					type: 'input',
					id: `assista-conf-${field.key}`,
					label: field.label,
					inputType: 'text',
					required: field.key !== 'addons_path',
					value: (this.confData[field.key as keyof typeof this.confData] as string) || ''
				});
				const input = floatingLabelDiv.querySelector('input')!;
				input.value = (this.confData[field.key as keyof typeof this.confData] as string) || '';
				inputs[field.key] = input;
				addTooltipOnOverflow(input);
				row.appendChild(floatingLabelDiv);
			}
			form.appendChild(row);
		});

		let errorMsg: HTMLDivElement | null = null;
		const showError = (msg: string) => {
			if (!errorMsg) {
				errorMsg = document.createElement('div');
				errorMsg.style.color = '#ff4d4f';
				errorMsg.style.fontSize = '0.95rem';
				errorMsg.style.marginTop = '0.5rem';
				errorMsg.style.textAlign = 'center';
				form.appendChild(errorMsg);
			}
			errorMsg.textContent = msg;
		};
		const clearError = () => { if (errorMsg) errorMsg.textContent = ''; };

		const skipBtn = AssistaComponents.createSecondaryButton((e) => {
			e.preventDefault();
			clearError();
			// Clear confData values and set conf_required to false
			this.confData.db_user = '';
			this.confData.db_password = '';
			this.confData.xmlrpc_port = '';
			this.confData.addons_path = '';
			this.confData.conf_required = false;
			this.step3Substep++;
			this.renderContent(modal);
		});

		const createBtn = AssistaComponents.createPrimaryButton((e) => {
			e.preventDefault();
			clearError();
			let valid = true;
			console.error("Asssista inputs", inputs)
			fields.forEach(field => {
				const input = inputs[field.key];
				if (!input.parentElement) return;
				const floatingLabelDiv = input.parentElement;
				if (field.key === 'addons_path') {
					// Skip validation for optional addons_path
					floatingLabelDiv?.classList.remove('assista-input-underline-error');
				} else if (!input.value.trim()) {
					floatingLabelDiv?.classList.add('assista-input-underline-error');
					valid = false;
				} else {
					floatingLabelDiv?.classList.remove('assista-input-underline-error');
				}
				input.addEventListener('input', () => {
					if (field.key === 'addons_path' || input.value.trim()) {
						floatingLabelDiv?.classList.remove('assista-input-underline-error');
					}
				});
			});
			if (!valid) {
				showError('Please fill in all fields.');
				return;
			}
			// Save confData
			fields.forEach(field => {
				if (field.key in this.confData) {
					(this.confData as any)[field.key] = inputs[field.key].value.trim();
				}
			});
			this.confData.conf_required = true;
			// Also save conf path to debugger dictionary for prefill
			if (this.pendingFolderUri) {
				const projectPath = this.pendingFolderUri.fsPath || this.pendingFolderUri.path || '';
				this.debuggerConfig.confPath = projectPath + '/odoo.conf';
			}
			// Show success and advance
			createBtn.disabled = true;
			this.step3Substep++;
			this.renderContent(modal);
		});

		const btnRow = AssistaComponents.createButtonRow([skipBtn, createBtn]);
		form.appendChild(btnRow);
		modal.appendChild(form);

		const links = document.createElement('div');
		links.style.color = "#d09c9e";
		links.style.display = 'flex';
		links.style.gap = '1.5rem';
		links.style.justifyContent = 'center';
		links.style.marginTop = '2rem';

		const dbSetupInfo = document.createElement('a');
		dbSetupInfo.href = '#';
		dbSetupInfo.style.color = '#d09c9e';
		dbSetupInfo.style.fontWeight = '700';
		dbSetupInfo.style.fontSize = '0.95rem';
		dbSetupInfo.textContent = 'Need help with postgres user setup?';
		dbSetupInfo.onclick = (e) => {
			e.preventDefault();
			this.showPostgresUserSetupInstruction(modal);
		};

		links.appendChild(dbSetupInfo);
		modal.appendChild(links);

		// Add Skip Odoo button to bottom right
		const skipOdooBtn = AssistaComponents.createSkipButton((e) => {
			e.preventDefault();
			this.step3Substep = this.totalSubsteps;
			this.renderContent(modal);
		}, 'Skip All');
		modal.appendChild(skipOdooBtn);

		// After each input is created in the relevant forms, add this:
		const allInputs = Array.from(form.querySelectorAll('input, select, textarea')).filter(el => {
			const input = el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
			return !input.disabled && input.type !== 'hidden';
		});

		// Ensure all inputs are properly configured for focus
		allInputs.forEach((el, idx) => {
			const input = el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
			// Ensure tabindex is set
			if (!input.tabIndex) input.tabIndex = 0;
			// Ensure pointer events are enabled
			input.style.pointerEvents = 'auto';

			el.addEventListener('keydown', (e) => {
				const ke = e as KeyboardEvent;
				if (ke.key === 'Enter') {
					ke.preventDefault();
					if (idx < allInputs.length - 1) {
						(allInputs[idx + 1] as HTMLElement).focus();
					} else {
						// Last input: trigger confirm/submit
						createBtn.click();
					}
				}
			});
		});
	}

	// Place this new method inside the AssistaSettingsOverlayService class, near other render helpers
	private async renderVenvInstallStep(modal: HTMLElement): Promise<void> {

		const backBtn = AssistaComponents.createBackButton((e) => {
			e.stopPropagation();
			this.step3Substep--;
			this.renderContent(modal);
		}, 'top-left');
		modal.appendChild(backBtn);

		// Insert custom SVG above the title
		const svgContainer = AssistaComponents.createSvgContainer(this.themeImages.venvSetup, 'Python venv');
		modal.appendChild(svgContainer);

		const title = document.createElement('span');
		title.className = 'assista-title';
		title.textContent = 'Install Python venv';
		modal.appendChild(title);

		const subtitle = AssistaComponents.createSubtitle(`Step ${this.step3Substep + 1} of ${this.totalSubsteps}`);
		modal.appendChild(subtitle);

		// Check and display Python versions
		const pythonVersionsDiv = AssistaComponents.createWarningDiv(
			'``',
			'',
			''
		);
		pythonVersionsDiv.style.display = 'none';
		modal.appendChild(pythonVersionsDiv);

		const form = document.createElement('form');
		form.style.display = 'flex';
		form.style.flexDirection = 'column';
		form.style.gap = '1.2rem';
		form.style.alignItems = 'center';
		form.style.margin = '1.2rem 0';
		form.onsubmit = (e) => { e.preventDefault(); };

		// Odoo version select (18.0 to 14.0 only)
		const odooVersionRow = document.createElement('div');
		odooVersionRow.style.width = '350px';
		const odooVersions = {
			'Odoo 19': '19.0',
			'Odoo 18': '18.0',
			'Odoo 17': '17.0',
			'Odoo 16': '16.0',
			'Odoo 15': '15.0',
			'Odoo 14': '14.0',
		};
		const odooVersion = this.venvInstallData.odoo_version ? this.venvInstallData.odoo_version
			: (this.odooProjectVersion && Object.values(odooVersions).includes(this.odooProjectVersion))
				? this.odooProjectVersion
				: '';

		const versionFloatingLabelDiv = AssistaComponents.createFloatingLabelField({
			type: 'select',
			id: 'assista-odoo-version-select',
			label: 'Odoo Version',
			options: odooVersions,
			required: true,
			value: odooVersion
		});
		const odooVersionSelect = versionFloatingLabelDiv.querySelector('select')!;
		odooVersionRow.appendChild(versionFloatingLabelDiv);
		form.appendChild(odooVersionRow);

		const response = await (window.vscode?.ipcRenderer?.invoke?.('vscode:assistaGetPythonData'));

		let supportVersion: Record<string, string> = {
			"Required Python not found": "N/A"
		};

		let pythonData: Record<string, { display: string; version: string }> = {}

		if (odooVersionSelect.value && response) {
			pythonData = this.getFilteredPythonPaths(response)
			supportVersion = this.normalizePythonPaths(pythonData)
		}



		// Python version select (only for 17.0 or 18.0)
		const pythonVersionRow = document.createElement('div');
		pythonVersionRow.style.width = '350px';
		const pythonFloatingLabelDiv = AssistaComponents.createFloatingLabelField({
			type: 'select',
			id: 'assista-python-version-select',
			label: 'Base Python',
			options: supportVersion,
			required: true,
			value: this.venvInstallData.python_path ? this.venvInstallData.python_path : ''
		});

		const pythonVersionSelect = pythonFloatingLabelDiv.querySelector('select')!;
		pythonVersionRow.appendChild(pythonFloatingLabelDiv);
		form.appendChild(pythonVersionRow);

		// Only show if Odoo version is 17.0 or 18.0

		if (odooVersionSelect.value && pythonVersionSelect.value) {
			const odooSupportedPython = this.getPythonVersion(odooVersionSelect.value as '18.0' | '17.0' | '16.0' | '15.0' | '14.0')
			let recommendedversion = Object.values(odooSupportedPython).some((v) =>
				pythonData[pythonVersionSelect.value].version.startsWith(v)
			);

			if (!recommendedversion) {
				let versions = Object.values(odooSupportedPython)
					.map(ver => `Python ${ver}`)
					.join(", ")
					.replace(/, ([^,]*)$/, ", or $1"); // turn last comma into ", or"

				let warningMessage = `Use ${versions} for Odoo ${odooVersionSelect.value.split('.')[0]}`;

				pythonVersionsDiv.textContent = warningMessage

				pythonVersionsDiv.style.display = '';
			}
		}

		form.appendChild(pythonVersionRow);

		// Update python version select visibility on Odoo version change
		odooVersionSelect.addEventListener('change', () => {
			pythonVersionsDiv.style.display = 'none';
			if (odooVersionSelect.value) {
				pythonVersionSelect.replaceChildren();
				if (odooVersionSelect.value && response) {
					pythonData = this.getFilteredPythonPaths(response)
					supportVersion = this.normalizePythonPaths(pythonData)
					if (Object.keys(supportVersion).length < 1) {
						supportVersion = { "Python not found": "N/A" };
					}
				}
				Object.entries(supportVersion).forEach(([label, val]) => {
					const option = document.createElement('option');
					option.value = val;
					option.textContent = label;
					pythonVersionSelect.appendChild(option);
				});
				if (pythonVersionSelect.value) {
					pythonFloatingLabelDiv.classList.add('has-value');
					if (odooVersionSelect.value) {
						pythonFloatingLabelDiv.classList.add('has-value');
						const odooSupportedPython = this.getPythonVersion(odooVersionSelect.value as '18.0' | '17.0' | '16.0' | '15.0' | '14.0')
						let recommendedversion = Object.values(odooSupportedPython).some((v) =>
							pythonData[pythonVersionSelect.value].version.startsWith(v)
						);

						if (!recommendedversion) {
							let versions = Object.values(odooSupportedPython)
								.map(ver => `Python ${ver}`)
								.join(", ")
								.replace(/, ([^,]*)$/, ", or $1"); // turn last comma into ", or"

							let warningMessage = `Use ${versions} for Odoo ${odooVersionSelect.value.split('.')[0]}`;

							pythonVersionsDiv.textContent = warningMessage

							pythonVersionsDiv.style.display = '';
						}
					}
				}
			} else {
				pythonVersionSelect.replaceChildren();
			}
		});

		pythonVersionSelect.addEventListener('change', () => {
			pythonVersionsDiv.style.display = 'none';
			if (pythonVersionSelect.value) {
				if (odooVersionSelect.value) {
					pythonFloatingLabelDiv.classList.add('has-value');
					const odooSupportedPython = this.getPythonVersion(odooVersionSelect.value as '18.0' | '17.0' | '16.0' | '15.0' | '14.0')
					let recommendedversion = Object.values(odooSupportedPython).some((v) =>
						pythonData[pythonVersionSelect.value].version.startsWith(v)
					);

					if (!recommendedversion) {
						let versions = Object.values(odooSupportedPython)
							.map(ver => `Python ${ver}`)
							.join(", ")
							.replace(/, ([^,]*)$/, ", or $1"); // turn last comma into ", or"

						let warningMessage = `Use ${versions} for Odoo ${odooVersionSelect.value.split('.')[0]}`;

						pythonVersionsDiv.textContent = warningMessage

						pythonVersionsDiv.style.display = '';
					}
				}
			}
		});

		// Error message
		let errorMsg: HTMLDivElement | null = null;
		const showError = (msg: string) => {
			if (!errorMsg) {
				errorMsg = document.createElement('div');
				errorMsg.style.color = '#ff4d4f';
				errorMsg.style.fontSize = '0.95rem';
				errorMsg.style.marginTop = '0.5rem';
				errorMsg.style.textAlign = 'center';
				form.appendChild(errorMsg);
			}
			errorMsg.textContent = msg;
		};
		const clearError = () => { if (errorMsg) errorMsg.textContent = ''; };

		const skipBtn = AssistaComponents.createSecondaryButton((e) => {
			e.preventDefault();
			clearError();
			// Clear venvInstallData values and set venv_required to false
			this.venvInstallData.odoo_version = '';
			this.venvInstallData.python_version = '';
			this.venvInstallData.python_path = '';
			this.venvInstallData.venv_required = false;
			this.step3Substep++;
			this.renderContent(modal);
		});

		const installBtn = AssistaComponents.createPrimaryButton(async (e) => {
			e.preventDefault();
			clearError();
			let valid = true;
			if (!odooVersionSelect.value) {
				versionFloatingLabelDiv.classList.add('assista-input-underline-error');
				valid = false;
			} else {
				versionFloatingLabelDiv.classList.remove('assista-input-underline-error');
			}
			if (!pythonVersionSelect.value || pythonVersionSelect.value == "N/A") {
				pythonFloatingLabelDiv.classList.add('assista-input-underline-error');
				valid = false;
			} else {
				pythonFloatingLabelDiv.classList.remove('assista-input-underline-error');
			}
			if (!valid) {
				showError('Please fill in all required fields.');
				return;
			}
			// Save venvInstallData dictionary
			this.venvInstallData = {
				odoo_version: odooVersionSelect.value,
				python_version: pythonData[pythonVersionSelect.value]?.version,
				python_path: pythonVersionSelect.value,
				venv_required: true
			};
			const projectPath = this.pendingFolderUri.fsPath || this.pendingFolderUri.path || '';
			this.debuggerConfig.pythonPath = `${projectPath}/venv/bin/python${this.venvInstallData.python_version.split(".").slice(0, 2).join(".")}`
			this.step3Substep++;
			this.renderContent(modal);
		});

		const btnRow = AssistaComponents.createButtonRow([skipBtn, installBtn]);
		form.appendChild(btnRow);
		modal.appendChild(form);

		const links = document.createElement('div');
		links.style.color = "#d09c9e";
		links.style.display = 'flex';
		links.style.gap = '1.5rem';
		links.style.justifyContent = 'center';
		links.style.marginTop = '2rem';

		const venvPrerequisite = document.createElement('a');
		venvPrerequisite.href = '#';
		venvPrerequisite.style.color = '#d09c9e';
		venvPrerequisite.style.fontWeight = '700';
		venvPrerequisite.style.fontSize = '0.95rem';
		venvPrerequisite.textContent = 'Have you done this prerequisites?';
		venvPrerequisite.onclick = (e) => {
			e.preventDefault();
			this.showPythonInstallInstructions(modal);
		};

		links.appendChild(venvPrerequisite);
		modal.appendChild(links);

		// Add Skip Odoo button to bottom right
		const skipOdooBtn = AssistaComponents.createSkipButton((e) => {
			e.preventDefault();
			this.step3Substep = this.totalSubsteps;
			this.renderContent(modal);
		}, 'Skip All');
		modal.appendChild(skipOdooBtn);

		// After each input is created in the relevant forms, add this:
		const allInputs = Array.from(form.querySelectorAll('input, select, textarea')).filter(el => {
			const input = el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
			return !input.disabled && input.type !== 'hidden';
		});

		// Ensure all inputs are properly configured for focus
		allInputs.forEach((el, idx) => {
			const input = el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
			// Ensure tabindex is set
			if (!input.tabIndex) input.tabIndex = 0;
			// Ensure pointer events are enabled
			input.style.pointerEvents = 'auto';

			el.addEventListener('keydown', (e) => {
				const ke = e as KeyboardEvent;
				if (ke.key === 'Enter') {
					ke.preventDefault();
					if (idx < allInputs.length - 1) {
						(allInputs[idx + 1] as HTMLElement).focus();
					} else {
						// Last input: trigger confirm/submit
						installBtn.click();
					}
				}
			});
		});
	}

	private renderDebuggerStep(modal: HTMLElement): void {
		// Add back button to top left
		const backBtn = AssistaComponents.createBackButton((e) => {
			e.stopPropagation();
			this.step3Substep--;
			this.renderContent(modal);
		});
		modal.appendChild(backBtn);

		// Insert new SVG above the title (from user)
		const svgContainer = AssistaComponents.createSvgContainer(this.themeImages.setupDebugger, 'Setup Debugger');
		modal.appendChild(svgContainer);

		const title = document.createElement('span');
		title.className = 'assista-title';
		title.textContent = 'Setup Debugger';
		modal.appendChild(title);

		const subtitle = AssistaComponents.createSubtitle(`Step ${this.step3Substep + 1} of ${this.totalSubsteps}`);
		modal.appendChild(subtitle);

		const form = document.createElement('form');
		form.style.display = 'flex';
		form.style.flexDirection = 'column';
		form.style.gap = '1.2rem';
		form.style.alignItems = 'center';
		form.style.margin = '2rem 0';
		form.onsubmit = (e) => { e.preventDefault(); };

		const fields = [
			{ key: 'pythonPath', label: 'Python Executable Path', type: 'text', placeholder: 'e.g. /usr/bin/python3' },
			{ key: 'odooBinPath', label: 'Odoo Bin Path', type: 'text', placeholder: 'e.g. /path/to/odoo-bin' },
			{ key: 'confPath', label: 'Odoo Config Path', type: 'text', placeholder: 'e.g. /path/to/odoo.conf' }
		];

		const inputs: { [k: string]: HTMLInputElement } = {};
		fields.forEach(async field => {
			const row = document.createElement('div');
			row.style.display = 'flex';
			row.style.flexDirection = 'column';
			row.style.width = '350px';

			let value = ''
			if (field.key === 'pythonPath' && !this.debuggerConfig.pythonPath && this.venvInstallData.venv_required && this.pendingFolderUri) {
				const projectPath = this.pendingFolderUri.fsPath || this.pendingFolderUri.path || '';
				value = `${projectPath}/venv/bin/python${this.venvInstallData.python_version.split(".").slice(0, 2).join(".")}`;
			} else if (field.key === 'odooBinPath' && !this.debuggerConfig.odooBinPath && this.pendingFolderUri) {
				const projectPath = this.pendingFolderUri.fsPath || this.pendingFolderUri.path || '';
				const odooBinFullPath = projectPath + '/odoo-bin';
				// Set a default value first
				value = this.debuggerConfig[field.key as keyof typeof this.debuggerConfig] || '';

				// Then check if the file exists asynchronously
				const fileService = this.instantiationService?.invokeFunction(accessor => accessor.get(IFileService));
				if (fileService) {
					fileService.exists(URI.file(odooBinFullPath)).then(exists => {
						if (exists) {
							// Update the input value if the file exists
							const input = inputs[field.key];
							if (input) {
								input.value = odooBinFullPath;
								// Update the floating label
								input.parentElement?.classList.add('has-value');
							}
						}
					}).catch(error => {
						console.error('[Assista] Error checking odoo-bin existence:', error);
					});
				}
			} else {
				value = this.debuggerConfig[field.key as keyof typeof this.debuggerConfig] || '';
			}

			const floatingLabelDiv = AssistaComponents.createFloatingLabelField({
				type: 'input',
				id: 'assista-' + field.key + '-input',
				label: field.label,
				inputType: field.type,
				required: true,
				value: value
			});
			const input = floatingLabelDiv.querySelector('input')!;
			input.style.width = '87%';
			addTooltipOnOverflow(input);

			inputs[field.key] = input;

			const browseBtn = AssistaComponents.createBrowseButton(async (ev) => {
				ev.stopPropagation();
				try {
					const fileDialogService = await this.getFileDialogService();
					const result = await fileDialogService.showOpenDialog({
						canSelectFiles: true,
						canSelectFolders: false,
						canSelectMany: false,
						title: `Select ${field.label}`,
						openLabel: 'Select File',
						defaultUri: this.pendingFolderUri || undefined
					});
					if (result && result.length > 0) {
						input.value = result[0].fsPath || result[0].path || '';
						input.value ? floatingLabelDiv.classList.add("has-value") : floatingLabelDiv.classList.remove("has-value")
					}
				} catch (err) {
					console.error('Failed to open file dialog:', err);
				}
			});
			browseBtn.style.position = 'absolute';
			browseBtn.style.top = '5px';
			browseBtn.style.right = '5px';
			const inputAdornmentRow = AssistaComponents.createInputAdornmentRow([floatingLabelDiv, browseBtn]);
			row.appendChild(inputAdornmentRow);
			form.appendChild(row);
		});

		let errorMsg: HTMLDivElement | null = null;
		const showError = (msg: string) => {
			if (!errorMsg) {
				errorMsg = document.createElement('div');
				errorMsg.style.color = '#ff4d4f';
				errorMsg.style.fontSize = '0.95rem';
				errorMsg.style.marginTop = '0.5rem';
				errorMsg.style.textAlign = 'center';
				form.appendChild(errorMsg);
			}
			errorMsg.textContent = msg;
		};
		const clearError = () => { if (errorMsg) errorMsg.textContent = ''; };

		const skipBtn = AssistaComponents.createSecondaryButton((e) => {
			e.preventDefault();
			clearError();
			this.debuggerConfig.pythonPath = '';
			this.debuggerConfig.odooBinPath = '';
			this.debuggerConfig.confPath = '';
			this.debugger_required = false;
			this.step3Substep++;
			this.renderContent(modal);
		});

		const confirmBtn = AssistaComponents.createPrimaryButton((e) => {
			e.preventDefault();
			clearError();
			let valid = true;
			fields.forEach(field => {
				const input = inputs[field.key];
				if (!input.value.trim()) {
					input.parentElement?.classList.add('assista-input-underline-error');
					valid = false;
				} else {
					input.parentElement?.classList.remove('assista-input-underline-error');
				}
				input.addEventListener('input', () => {
					if (input.value.trim()) {
						input.parentElement?.classList.remove('assista-input-underline-error');
					}
				});
			});
			if (!valid) {
				showError('Please fill in all fields.');
				return;
			}
			// Save debuggerConfig
			fields.forEach(field => {
				this.debuggerConfig[field.key as keyof typeof this.debuggerConfig] = inputs[field.key].value.trim();
			});
			this.debugger_required = true;
			this.step3Substep++;
			this.renderContent(modal);
		});
		const btnRow = AssistaComponents.createButtonRow([skipBtn, confirmBtn]);
		form.appendChild(btnRow);
		modal.appendChild(form);

		// After each input is created in the relevant forms, add this:
		const allInputs = Array.from(form.querySelectorAll('input, select, textarea')).filter(el => {
			const input = el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
			return !input.disabled && input.type !== 'hidden';
		});

		// Ensure all inputs are properly configured for focus
		allInputs.forEach((el, idx) => {
			const input = el as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
			// Ensure tabindex is set
			if (!input.tabIndex) input.tabIndex = 0;
			// Ensure pointer events are enabled
			input.style.pointerEvents = 'auto';

			el.addEventListener('keydown', (e) => {
				const ke = e as KeyboardEvent;
				if (ke.key === 'Enter') {
					ke.preventDefault();
					if (idx < allInputs.length - 1) {
						(allInputs[idx + 1] as HTMLElement).focus();
					} else {
						// Last input: trigger confirm/submit
						confirmBtn.click();
					}
				}
			});
		});
	}

	private renderThemeStep(modal: HTMLElement): void {
		// Insert custom SVG above the title
		const svgContainer = AssistaComponents.createSvgContainer(this.themeImages.themeSelector, 'Theme Selector');
		modal.appendChild(svgContainer);

		const title = document.createElement('span');
		title.className = 'assista-title';
		title.textContent = 'Pick your vibe';
		modal.appendChild(title);
		const subheading = document.createElement('div');
		subheading.textContent = 'Light for clarity, Dark for focus';
		subheading.style.color = '#b7adc6';
		subheading.style.fontSize = '0.93rem';
		subheading.style.fontWeight = '300';
		subheading.style.letterSpacing = '0.01em';
		subheading.style.fontFamily = 'inherit';
		subheading.style.textAlign = 'center';
		subheading.style.marginBottom = '2.2rem';
		subheading.style.marginTop = '0.2rem';
		modal.appendChild(subheading);

		// Use global theme images
		const assistaLightSVG = this.themeImages.assistaLight;
		const assistaDarkSVG = this.themeImages.assistaDark;
		const assistaMidnightSVG = this.themeImages.assistaMidnight;
		const themes = [
			{ name: 'Assista Midnight', realName: 'Assista Midnight', img: assistaMidnightSVG },
			{ name: 'Assista Light', realName: 'Assista Light', img: assistaLightSVG },
			{ name: 'Assista Dark', realName: 'Assista Dark', img: assistaDarkSVG },
		];

		// Set Assista Midnight as default selected theme
		if (!this.selectedTheme) {
			this.selectedTheme = 'Assista Midnight';
		}
		const themeGrid = document.createElement('div');
		themeGrid.className = 'assista-theme-grid';
		themeGrid.style.display = 'flex';
		themeGrid.style.flexDirection = 'row';
		themeGrid.style.justifyContent = 'center';
		themeGrid.style.alignItems = 'center';
		themeGrid.style.gap = '1.5rem';
		themeGrid.style.flexWrap = 'nowrap';
		const cardElements: HTMLDivElement[] = [];
		themes.forEach(theme => {
			const card = document.createElement('div');
			card.className = 'assista-theme-card';
			card.style.flex = '1';
			card.style.maxWidth = '180px';
			card.style.minWidth = '150px';
			const img = document.createElement('div');
			img.className = 'assista-theme-img';
			img.style.backgroundColor = '#fff';
			if (theme.img) {
				img.style.backgroundImage = `url('${theme.img}')`;
				img.style.backgroundSize = 'cover';
				img.style.backgroundPosition = 'center';
				img.style.backgroundRepeat = 'no-repeat';
			}
			card.appendChild(img);
			const name = document.createElement('div');
			name.className = 'assista-theme-name';
			name.textContent = theme.name;
			card.appendChild(name);
			card.onclick = () => {
				this.selectedTheme = theme.realName;
				// Persist user-scoped welcome theme selection
				cardElements.forEach(c => c.classList.remove('selected'));
				card.classList.add('selected');
				// Only save the selection, do not apply the theme yet
			};
			// Mark as selected if matches current
			if (this.selectedTheme === theme.realName) {
				card.classList.add('selected');
			}
			cardElements.push(card);
			themeGrid.appendChild(card);
		});
		modal.appendChild(themeGrid);

		// Add a Back button to the top left corner
		const backBtnTopLeft = AssistaComponents.createBackButton((e) => {
			e.stopPropagation();
			this.step3Substep--;
			this.renderContent(modal);
		}, 'top-left');
		modal.appendChild(backBtnTopLeft);
		// Only the Finish button at the bottom
		const nextBtn3 = AssistaComponents.createPrimaryButton((e) => {
			this.step3Substep = 4;
			this.renderContent(modal);
		}, 'Finish');
		modal.appendChild(nextBtn3);

		const quoteBox = document.createElement('div');
		quoteBox.style.textAlign = 'center';
		quoteBox.style.color = '#b7adc6';
		quoteBox.style.fontSize = '0.90rem';
		quoteBox.style.marginTop = '0.7rem';
		quoteBox.style.marginBottom = '0.2rem';
		quoteBox.style.opacity = '0.85';
		quoteBox.style.fontStyle = 'italic';
		quoteBox.style.maxWidth = '420px';
		quoteBox.style.marginLeft = 'auto';
		quoteBox.style.marginRight = 'auto';
		quoteBox.style.transition = 'opacity 0.2s';
		quoteBox.classList.add('assista-final-quote');
		modal.appendChild(quoteBox);
	}

	private async renderConfigurationStepV2(modal: HTMLElement): Promise<void> {
		modal.style.position = 'relative';
		// --- Add prominent title below the logo, above the quote ---

		// Insert Logo SVG above the message (reuse from step 0)
		const logoContainer = document.createElement('div');
		logoContainer.id = 'assista-logo-container';
		logoContainer.style.display = 'flex';
		logoContainer.style.justifyContent = 'center';
		logoContainer.style.alignItems = 'center';
		logoContainer.style.marginBottom = '1.7rem';
		logoContainer.style.marginTop = '1rem';
		logoContainer.classList.add('assista-logo-float');

		const svg = AssistaSvgUtils.getAssistaLogoSvgElement();

		logoContainer.appendChild(svg);
		modal.appendChild(logoContainer);

		const finalStepTitle = document.createElement('div');
		finalStepTitle.id = 'assista-final-step-title';
		finalStepTitle.className = 'assista-title assista-title-gradient';
		finalStepTitle.textContent = 'Setting up your Odoo development environment';
		finalStepTitle.style.fontSize = '1.4rem';
		finalStepTitle.style.textAlign = 'center';
		finalStepTitle.style.marginBottom = '0.7rem';
		finalStepTitle.style.marginTop = '0.2rem';
		modal.appendChild(finalStepTitle);

		const tinyText = document.createElement('div');
		tinyText.id = 'assista-final-step-tiny-text';
		tinyText.textContent = '';
		tinyText.style.fontSize = '0.85rem';
		tinyText.style.color = '#999';
		tinyText.style.textAlign = 'center';
		tinyText.style.marginTop = '0.3rem';
		modal.appendChild(tinyText);

		if (this.venvInstallData.venv_required) {
			finalStepTitle.textContent = 'Creating Python virtual environment';

			tinyText.textContent = 'Initializing virtual environment installation...';

			let latestProgressUpdate: ProgressUpdate = {
				mainStep: "init",
				subStep: "init",
				message: "No progress yet",
				status: "in-progress",
				errorReason: null,
				timestamp: Date.now(),
			};

			const progressListener = (_event: any, update: ProgressUpdate) => {

				latestProgressUpdate = update

				// Always show the message in UI
				tinyText.textContent = update.message;
			};

			window.vscode?.ipcRenderer?.on(
				"vscode:assistaVenvInstall:progress",
				progressListener
			);

			try {

				const targetPath = this.pendingFolderUri.fsPath || this.pendingFolderUri.path || '';
				const odooVersion = this.venvInstallData.odoo_version

				const result = await window.vscode?.ipcRenderer?.invoke?.(
					'vscode:assistaVenvInstall',
					targetPath,
					this.venvInstallData.python_path,
					odooVersion,
				);

				if (result && !result.success) {
					if (latestProgressUpdate.errorReason === 'branchNotFound') {
						finalStepTitle.textContent = "Empty virtual environment created";
						tinyText.style.maxWidth = "50%";

						tinyText.textContent = "Virtual environment was created, but packages could not be installed. This happens when the selected Odoo and Python versions are not recommended. Please choose a compatible Python version or install packages manually.";

						// Flag to check if user clicked continue
						let continueClicked = false;
						let editVenvMenu = false;

						const countDown = document.createElement('div');
						countDown.style.display = 'flex';
						countDown.style.gap = '1.5rem';
						countDown.style.justifyContent = 'center';
						countDown.style.marginTop = '3rem'
						countDown.style.color = '#e3b2b3';

						const links = document.createElement('div');
						links.style.display = 'flex';
						links.style.gap = '1.5rem';
						links.style.justifyContent = 'center';
						links.style.marginTop = '3rem'

						// Create the "Continue" link as a separate element
						const continueLink = document.createElement('a');
						continueLink.href = "#";
						continueLink.textContent = "Continue";
						continueLink.style.color = '#e3b2b3';
						continueLink.style.fontSize = "1.1em"; // tiny link
						continueLink.addEventListener('click', (e) => {
							e.preventDefault();
							continueClicked = true; // set flag to true
						});


						const editVenv = document.createElement('a');
						editVenv.href = "#";
						editVenv.textContent = "Back";
						editVenv.style.color = '#e3b2b3';
						editVenv.style.fontSize = "1.1em"; // tiny link
						editVenv.addEventListener('click', (e) => {
							e.preventDefault();
							editVenv.style.cursor = 'wait';
							editVenvMenu = true;
						});

						links.appendChild(editVenv)
						links.appendChild(continueLink);

						// Append the continue link after tinyText safely
						if (tinyText.parentNode) {
							if (tinyText.nextSibling) {
								tinyText.parentNode.insertBefore(countDown, tinyText.nextSibling);
								tinyText.parentNode.insertBefore(links, countDown);
							} else {
								tinyText.parentNode.appendChild(countDown);
								tinyText.parentNode.appendChild(links);
							}
						}

						// Countdown loop from 10 to 0
						for (let i = 30; i >= 0; i--) {
							if (continueClicked) {
								links.style.display = 'none';
								break;
							};

							if (editVenvMenu) {
								this.step3Substep = 1;
								this.renderContent(modal)
								return
							}

							countDown.textContent = `Opening workspace in ${i}s`;

							await new Promise(resolve => setTimeout(resolve, 1000));
						}

						if (editVenvMenu) {
							this.step3Substep = 1;
							this.renderContent(modal)
							return
						}

						links.style.display = 'none';
						countDown.style.display = 'none';

					} else {
						this.showErrorModal(modal, latestProgressUpdate);
						return;
					}
				}

				this.venvInstallData.venv_required = false;

			} catch (err) {
				this.showErrorModal(modal, latestProgressUpdate)
			}
		}

		const start = Date.now();

		finalStepTitle.textContent = 'Setting up your Odoo development environment';
		tinyText.textContent = 'preparing your workspace...';

		if (this.confData.conf_required) {

			tinyText.textContent = 'Creating Odoo Conf file';


			try {
				const fileService = this.instantiationService?.invokeFunction(accessor => accessor.get(IFileService));
				if (!fileService) throw new Error('FileService not available');
				const projectPath = this.pendingFolderUri.fsPath || this.pendingFolderUri.path || '';
				const userAddonsPath = this.confData.addons_path;
				let addonsPathLine = `${projectPath}/addons`;
				if (userAddonsPath && userAddonsPath.trim() !== '') {
					addonsPathLine += `,${userAddonsPath}`;
				}

				const accessPortVariable = (this.odooProjectVersion && this.odooProjectVersion === '19.0')
					? 'http_port'
					: 'xmlrpc_port';
				const confContent = `[options]\nadmin_passwd = admin\ndb_host = localhost\ndb_port = 5432\ndb_user = ${this.confData.db_user}\ndb_password = ${this.confData.db_password}\naddons_path = ${addonsPathLine}\n${accessPortVariable} = ${this.confData.xmlrpc_port}\n`;
				const confUri = URI.joinPath(this.pendingFolderUri, 'odoo.conf');
				await fileService.createFile(confUri, VSBuffer.fromString(confContent), { overwrite: true } as ICreateFileOptions);
				this.confData.conf_required = false;
				this.debugLog('odoo.conf created', { path: confUri.toString() });
				console.log('[Assista] odoo.conf created successfully:', confUri.toString());

				setTimeout(() => {

				}, 1000);
			} catch (err) {
				let latestProgressUpdate: ProgressUpdate = {
					mainStep: "conf-creator",
					subStep: "conf-creator",
					message: err.message || "Hmm… something went wrong while creating the odoo.conf...",
					status: "error",
					timestamp: Date.now(),
				};
				this.showErrorModal(modal, latestProgressUpdate)
				return;
			}


		}

		if (this.debugger_required) {
			try {
				const fileService = this.instantiationService?.invokeFunction(accessor => accessor.get(IFileService));
				if (!fileService) throw new Error('FileService not available');
				const vscodeDirUri = URI.joinPath(this.pendingFolderUri, '.vscode');
				try { await fileService.createFolder(vscodeDirUri); } catch { }
				const launchJsonUri = URI.joinPath(vscodeDirUri, 'launch.json');
				const launchJson = {
					version: '0.2.0',
					configurations: [
						{
							name: 'Odoo Debug',
							type: 'python',
							noDebug: true,
							request: 'launch',
							program: this.debuggerConfig.odooBinPath,
							args: [
								'-c',
								this.debuggerConfig.confPath
							],
							python: this.debuggerConfig.pythonPath,
							console: 'internalConsole',
							justMyCode: false
						}
					]
				};
				await fileService.createFile(launchJsonUri, VSBuffer.fromString(JSON.stringify(launchJson, null, 2)), { overwrite: true });
				this.debugger_required = false;
			} catch (err) {
				let latestProgressUpdate: ProgressUpdate = {
					mainStep: "setup-debugger",
					subStep: "setup-debugger",
					message: err.message || "Hmm… something went wrong while creating the debugger...",
					status: "error",
					timestamp: Date.now(),
				};
				this.showErrorModal(modal, latestProgressUpdate)
				return;
			}
		}

		if (this.selectedTheme) {
			try {
				await this.applySelectedTheme();
				console.log('[Assista] Theme applied successfully:', this.selectedTheme);
				this.selectedTheme = null;
			} catch (err) {
				let latestProgressUpdate: ProgressUpdate = {
					mainStep: "theme-apply",
					subStep: "theme-apply",
					message: err.message || "Hmm… something went wrong while applying selected...",
					status: "error",
					timestamp: Date.now(),
				};
				this.showErrorModal(modal, latestProgressUpdate)
				return;
			}
		}

		const end = Date.now();
		const elapsed = end - start;

		let waitTime = 3000 - elapsed;

		if (elapsed > 3000) {
			waitTime = 0;
		}

		setTimeout(() => {

		}, waitTime);

		finalStepTitle.textContent = "Assista IDE is ready. Your Odoo workspace is all set"
		tinyText.textContent = "Please wait a moment while we launch your workspace";

		setTimeout(async () => {
			if (this.pendingFolderUri) {
				let hostService = this.hostService;
				if (!hostService) {
					hostService = await this.getHostService();
				}
				await hostService.openWindow([{ folderUri: this.pendingFolderUri }], { forceNewWindow: false });
				this.hide();
			}

		}, 3000);
	}

	private showErrorModal(modal: HTMLElement, latestProgressUpdate: ProgressUpdate | null) {
		// Access existing elements by id
		const finalStepTitle = document.getElementById('assista-final-step-title');
		const tinyText = document.getElementById('assista-final-step-tiny-text');
		const svgContainer = document.getElementById('assista-logo-container')

		svgContainer?.replaceChildren();

		const svgImg = document.createElement('img');
		svgImg.src = this.themeImages.assistaCat;
		svgImg.alt = "alt";
		svgImg.style.width = '190px';
		svgImg.style.height = '190px';
		svgImg.style.display = 'block';

		// const newSvg = AssistaSvgUtils.getErrorIconSvgElement()

		svgContainer?.appendChild(svgImg);

		// Determine error message and step
		let errorMsg = 'Failed to create virtual environment.';
		if (latestProgressUpdate?.status === "error") {
			if (latestProgressUpdate?.message) {
				errorMsg = latestProgressUpdate.message;
			}
		}

		const friendlyErrors = [
			"Oops! Something went wrong.",
			"Uh-oh! That didn’t work as expected."
		];

		const randomIndex = Math.floor(Math.random() * friendlyErrors.length);
		const randomErrorMessage = friendlyErrors[randomIndex];

		// Update content
		if (finalStepTitle) {
			finalStepTitle?.classList.remove('assista-title-gradient');
			finalStepTitle.textContent = randomErrorMessage;
		}

		if (tinyText) {
			tinyText.style.color = 'white';
			tinyText.textContent = errorMsg;
		}

		// Links container
		const links = document.createElement('div');
		links.style.color = '#a0f3f3ff';
		links.style.display = 'flex';
		links.style.gap = '1.5rem';
		links.style.justifyContent = 'center';
		links.style.position = 'absolute';
		links.style.bottom = '3rem';

		// Try Again link
		const tryAgain = document.createElement('a');
		tryAgain.href = '#';
		tryAgain.style.color = '#78ebebff';
		tryAgain.textContent = 'Try Again';
		tryAgain.onclick = (e) => {
			e.preventDefault();
			this.renderContent(modal);
		};

		// Open Workspace link
		const openWorkspace = document.createElement('a');
		openWorkspace.style.color = '#78ebebff';
		openWorkspace.href = '#';
		openWorkspace.textContent = 'Open Workspace';
		openWorkspace.onclick = async (e) => {
			e.preventDefault();
			if (this.pendingFolderUri) {
				let hostService = this.hostService;
				if (!hostService) {
					hostService = await this.getHostService();
				}
				await hostService.openWindow([{ folderUri: this.pendingFolderUri }], { forceNewWindow: false });
				this.hide();
			}
		};

		// Documentation link
		const seeDocs = document.createElement('a');
		seeDocs.style.color = '#78ebebff';
		seeDocs.href = 'https://docs.cybrosys.com/assista-ide/';
		seeDocs.target = '_blank';
		seeDocs.textContent = 'See Documentation';

		links.appendChild(tryAgain);
		links.appendChild(openWorkspace);
		links.appendChild(seeDocs);

		modal.appendChild(links);
	}

	private async showPythonInstallInstructions(modal: HTMLElement): Promise<void> {

		type CommandStep = {
			title: string;
			description: string;
			command: string;
		};

		const commands: Record<string, CommandStep[]> = {
			"3.13": [
				{
					title: "Add Deadsnakes Repository",
					description:
						"Adds the Deadsnakes PPA repository and updates the package list to install newer Python versions (required for Python 3.13).",
					command: `sudo add-apt-repository ppa:deadsnakes/ppa -y\nsudo apt-get update`,
				},
				{
					title: "Install Python 3.13",
					description:
						"Installs Python 3.13 and its development headers required for Odoo development.",
					command: `sudo apt install -y python3.13 python3.13-dev`,
				},
				{
					title: "Install Odoo Core Dependencies",
					description:
						"Installs Git, pip, and essential system libraries required to compile and run Odoo with Python 3.13. Includes support for PostgreSQL, XML, SSL, LDAP, image processing, scientific computations, and performance optimization.",
					command: `sudo apt install -y git python3-pip build-essential libjpeg-dev libpq-dev libjpeg8-dev libxml2-dev libssl-dev libffi-dev libmysqlclient-dev libxslt1-dev zlib1g-dev libsasl2-dev libldap2-dev liblcms2-dev libblas-dev libatlas-base-dev`,
				},
				{
					title: "Install Node.js and LESS Compiler",
					description:
						"Installs npm and sets up Node.js for Odoo frontend asset compilation. Also installs the LESS CSS preprocessor and clean-css plugin, which are required to compile and optimize Odoo's web assets.",
					command: `sudo apt install -y npm\nsudo ln -s /usr/bin/nodejs /usr/bin/node\nsudo npm install -g less less-plugin-clean-css\nsudo apt install -y node-less`,
				},
				{
					title: "Install Python venv Module",
					description:
						"Installs the Python 3.13 venv module, which is required to create and manage isolated virtual environments for running Odoo.",
					command: `sudo apt install -y python3.13-venv`,
				}
			],
			"3.12": [
				{
					title: "Add Deadsnakes Repository",
					description:
						"Adds the Deadsnakes PPA repository and updates the package list to install newer Python versions (required for Python 3.12).",
					command: `sudo add-apt-repository ppa:deadsnakes/ppa -y\nsudo apt-get update`,
				},
				{
					title: "Install Python 3.12",
					description:
						"Installs Python 3.12 and its development headers required for Odoo development.",
					command: `sudo apt install -y python3.12 python3.12-dev`,
				},
				{
					title: "Install Odoo Core Dependencies",
					description:
						"Installs Git, pip, and essential system libraries required to compile and run Odoo with Python 3.12. Includes support for PostgreSQL, XML, SSL, LDAP, image processing, scientific computations, and performance optimization.",
					command: `sudo apt install -y git python3-pip build-essential libjpeg-dev libpq-dev libjpeg8-dev libxml2-dev libssl-dev libffi-dev libmysqlclient-dev libxslt1-dev zlib1g-dev libsasl2-dev libldap2-dev liblcms2-dev libblas-dev libatlas-base-dev`,
				},
				{
					title: "Install Node.js and LESS Compiler",
					description:
						"Installs npm and sets up Node.js for Odoo frontend asset compilation. Also installs the LESS CSS preprocessor and clean-css plugin, which are required to compile and optimize Odoo's web assets.",
					command: `sudo apt install -y npm\nsudo ln -s /usr/bin/nodejs /usr/bin/node\nsudo npm install -g less less-plugin-clean-css\nsudo apt install -y node-less`,
				},
				{
					title: "Install Python venv Module",
					description:
						"Installs the Python 3.12 venv module, which is required to create and manage isolated virtual environments for running Odoo.",
					command: `sudo apt install -y python3.12-venv`,
				}
			],
			"3.10": [
				{
					title: "Install Python 3.10",
					description:
						"Installs Python 3.10 and its development headers required for Odoo development.",
					command: `sudo apt update && sudo apt install -y python3.10 python3.10-dev`,
				},
				{
					title: "Install Odoo Core Dependencies",
					description:
						"Installs Git, pip, Python development headers, and essential system libraries needed for Odoo development with Python 3.10. Includes support for PostgreSQL, XML, SSL, LDAP, image processing, scientific computations, and performance optimization.",
					command: `sudo apt install -y git python3-pip python-dev python3-dev libxml2-dev libxslt1-dev zlib1g-dev libsasl2-dev libldap2-dev build-essential libssl-dev libffi-dev libmysqlclient-dev libjpeg-dev libpq-dev libjpeg8-dev liblcms2-dev libblas-dev libatlas-base-dev`,
				},
				{
					title: "Install Node.js and LESS Compiler",
					description:
						"Installs npm and sets up Node.js for Odoo frontend asset compilation. Also installs the LESS CSS preprocessor and clean-css plugin, which are required to compile and optimize Odoo's web assets.",
					command: `sudo apt install -y npm\nsudo ln -s /usr/bin/nodejs /usr/bin/node\nsudo npm install -g less less-plugin-clean-css\nsudo apt-get install -y node-less`,
				},
				{
					title: "Install Python venv Module",
					description:
						"Installs the Python 3.10 venv module, which is required to create and manage isolated virtual environments for running Odoo.",
					command: `sudo apt install python3.10-venv`,
				}
			],
			"3.8": [
				{
					title: "Install Python 3.8",
					description:
						"Installs Python 3.8 and its development headers required for Odoo development.",
					command: `sudo apt update && sudo apt install -y python3.8 python3.8-dev`,
				},
				{
					title: "Add Deadsnakes Repository (Optional)",
					description:
						"Adds the Deadsnakes PPA if Python 3.8 is not available in the system repositories.",
					command: `sudo add-apt-repository ppa:deadsnakes/ppa -y\nsudo apt-get update`,
				},
				{
					title: "Install Odoo Core Dependencies",
					description:
						"Installs Git, pip, Python 3.8 development headers, and essential system libraries required for Odoo with Python 3.8. Includes PostgreSQL, XML, SSL, LDAP, image processing, scientific computations, and performance optimization support.",
					command: `sudo apt install -y git python3-pip python3.8-dev build-essential libxml2-dev libxslt1-dev zlib1g-dev libsasl2-dev libldap2-dev libssl-dev libffi-dev libmysqlclient-dev libjpeg-dev libpq-dev libjpeg8-dev liblcms2-dev libblas-dev libatlas-base-dev`,
				},
				{
					title: "Install Node.js and LESS Compiler",
					description:
						"Installs npm and sets up Node.js for Odoo frontend asset compilation. Also installs the LESS CSS preprocessor and clean-css plugin, required to compile and optimize Odoo's web assets.",
					command: `sudo apt install -y npm\nsudo ln -s /usr/bin/nodejs /usr/bin/node\nsudo npm install -g less less-plugin-clean-css\nsudo apt-get install -y node-less`,
				},
				{
					title: "Install Python venv Module",
					description:
						"Installs the Python 3.8 venv module, which is required to create and manage isolated virtual environments for running Odoo.",
					command: `sudo apt install python3.8-venv`,
				}
			],

		};

		// Remove existing content
		while (modal.firstChild) {
			modal.removeChild(modal.firstChild);
		}

		// Add back button to top left
		const backBtn = AssistaComponents.createBackButton((e) => {
			e.stopPropagation();
			this.renderContent(modal);
		});
		modal.appendChild(backBtn);

		const headerDiv = document.createElement('div');
		headerDiv.style.display = 'flex';
		headerDiv.style.flexDirection = 'column';
		headerDiv.style.alignItems = 'center';
		headerDiv.style.justifyContent = 'flex-start';
		headerDiv.style.width = '100%';
		headerDiv.style.marginBottom = '1.5rem';
		headerDiv.style.flexShrink = '0';


		const title = AssistaComponents.createTypingSubtitle("Odoo Setup Prerequisites by Python Version", '1.65rem');
		title.style.setProperty('font-size', '1.65rem', 'important');
		title.style.setProperty('font-weight', '700', 'important');

		headerDiv.appendChild(title);

		const subtitle = document.createElement('div');
		subtitle.textContent = 'To create a Python virtual environment, please ensure you have the following prerequisites installed on your system:';
		subtitle.style.color = '#999';
		subtitle.style.setProperty('font-weight', '400', 'important');
		subtitle.style.textAlign = 'center';
		subtitle.style.marginBottom = '2.5rem';
		subtitle.style.fontSize = '0.95rem';
		headerDiv.appendChild(subtitle);

		modal.appendChild(headerDiv);

		const pythonVersions = Object.keys(commands);

		const pythonPlans = pythonVersions.map((ver, index) => ({
			value: ver,
			label: `Python ${ver}`,
			color: 'rosegold' as "silver" | "gold" | "platinum" | "rosegold",
			checked: index === 0
		}));

		const pythonRadioParentDivResponsive = document.createElement('div');
		pythonRadioParentDivResponsive.style.width = 'clamp(200px, 30%, 400px)';
		pythonRadioParentDivResponsive.style.display = "flex";
		pythonRadioParentDivResponsive.style.flexDirection = "column";

		const pythonRadioDivResponsive = AssistaComponents.createGlassRadioGroup(pythonPlans);

		pythonRadioParentDivResponsive.appendChild(pythonRadioDivResponsive);
		modal.appendChild(pythonRadioParentDivResponsive);

		pythonRadioParentDivResponsive.addEventListener('change', async () => {
			await instructionController();
		});

		await instructionController();

		async function instructionController() {

			document.getElementById('assista-python-instructions-container')?.remove();
			const selectedVersion = pythonRadioParentDivResponsive.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value || pythonVersions[0];
			const instructions = commands[selectedVersion] || [];

			const mainDiv = document.createElement('div');
			mainDiv.id = 'assista-python-instructions-container';
			mainDiv.style.display = 'flex';
			mainDiv.style.flex = '1 1 auto';
			mainDiv.style.flexDirection = 'column';
			mainDiv.style.justifyContent = 'flex-start';
			mainDiv.style.width = '70%';
			mainDiv.style.marginTop = '2.5rem';
			mainDiv.style.alignItems = 'center';
			mainDiv.style.maxHeight = '70vh';
			mainDiv.style.overflowY = 'auto';
			mainDiv.style.overflowX = 'hidden';
			mainDiv.style.paddingRight = '1rem';

			const style = document.createElement('style');
			style.textContent = `
			#assista-python-instructions-container::-webkit-scrollbar {
				width: 6px; /* width of vertical scrollbar */
			}
			#assista-python-instructions-container::-webkit-scrollbar-track {
				background: #242931ff; /* track color */
				border-radius: 4px;
			}
			#assista-python-instructions-container::-webkit-scrollbar-thumb {
				background: #bc8487; /* thumb color */
				border-radius: 4px;
			}
			#assista-python-instructions-container::-webkit-scrollbar-thumb:hover {
				background: #bd8a8cff; /* hover color */
			}
			`;

			document.head.appendChild(style);

			instructions.forEach((step, index) => {
				const stepDiv = document.createElement('div');
				stepDiv.style.padding = '1rem';
				stepDiv.style.marginBottom = '1.5rem';
				stepDiv.style.width = '80%';
				stepDiv.style.display = 'flex';
				stepDiv.style.flexDirection = 'column';
				stepDiv.style.alignItems = 'flex-start';
				stepDiv.style.gap = '0.25rem';

				const commandTitle = AssistaComponents.createSubtitle(step.title);
				commandTitle.style.margin = '0';
				commandTitle.style.setProperty('margin-bottom', '0.25rem', 'important');
				commandTitle.style.textAlign = 'left';
				commandTitle.style.setProperty('font-weight', '700', 'important');
				commandTitle.style.setProperty('font-size', '1.20rem', 'important');
				commandTitle.style.lineHeight = '1.3';

				const description = document.createElement('div');
				description.textContent = step.description;
				description.style.width = '100%';
				description.style.color = '#999';
				description.style.textAlign = 'left';
				description.style.margin = '0';
				description.style.marginTop = '0.25rem';
				description.style.marginBottom = '1.5rem';
				description.style.fontSize = '0.97rem';
				description.style.lineHeight = '1.5';


				const commandBox = document.createElement('div');
				commandBox.textContent = step.command;
				commandBox.style.position = 'relative';
				commandBox.style.width = '100%';
				commandBox.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
				commandBox.style.padding = '1.25rem 2rem';
				commandBox.style.borderRadius = '6px';
				commandBox.style.fontFamily = `'Ubuntu Mono', monospace`;
				commandBox.style.fontSize = '0.9rem';
				commandBox.style.lineHeight = '1.5';
				commandBox.style.letterSpacing = '0.5px';
				commandBox.style.color = '#999';
				commandBox.style.whiteSpace = 'pre-wrap';
				commandBox.style.wordBreak = 'break-all';
				commandBox.style.userSelect = 'all';

				// Create the label
				const bashLabel = document.createElement('span');
				bashLabel.textContent = 'bash';
				bashLabel.style.position = 'absolute';
				bashLabel.style.top = '4px';
				bashLabel.style.right = '4px';
				bashLabel.style.background = '#2d2d2d';
				bashLabel.style.color = '#eaeee2ff';
				bashLabel.style.fontSize = '0.75rem';
				bashLabel.style.fontFamily = `'Ubuntu Mono', 'JetBrains Mono', monospace`;
				bashLabel.style.padding = '1.5px 6px';
				bashLabel.style.borderRadius = '4px';

				const copyBtn = document.createElement('span');
				copyBtn.style.display = 'none';
				copyBtn.className = 'codicon codicon-copy';
				copyBtn.title = 'Copy to clipboard';
				copyBtn.style.position = 'absolute';
				copyBtn.style.cursor = 'pointer';
				copyBtn.style.top = '50%';
				copyBtn.style.right = '10px';
				copyBtn.style.transform = 'translateY(-50%)';
				copyBtn.style.background = '#bd8a8cff';
				copyBtn.style.color = '#eaeee2ff';
				copyBtn.style.fontSize = '0.75rem';
				copyBtn.style.fontFamily = `'Ubuntu Mono', 'JetBrains Mono', monospace`;
				copyBtn.style.padding = '13px 13px';
				copyBtn.style.borderRadius = '4px';
				copyBtn.onclick = async () => {
					try {
						const result = await window.vscode?.ipcRenderer?.invoke?.(
							'vscode:copyCommandToClipboard',
							step.command,
						);
						if (result) {
							copyBtn.className = 'codicon codicon-check';
							copyBtn.title = 'Copied!';
							setTimeout(() => {
								copyBtn.className = 'codicon codicon-copy';
								copyBtn.title = 'Copy to clipboard';
							}, 2000);
						}
						else {
							copyBtn.className = 'codicon codicon-error';
							copyBtn.title = 'Something went wrong';
							setTimeout(() => {
								copyBtn.className = 'codicon codicon-copy';
								copyBtn.title = 'Copy to clipboard';
							}, 2000);
						}
					} catch (err) {
						console.error('Failed to copy command to clipboard:', err);
						copyBtn.className = 'codicon codicon-error';
						copyBtn.title = 'Something went wrong';
						setTimeout(() => {
							copyBtn.className = 'codicon codicon-copy';
							copyBtn.title = 'Copy to clipboard';
						}, 2000);
					}
				};
				commandBox.appendChild(bashLabel);
				commandBox.appendChild(copyBtn);
				commandBox.addEventListener('mouseenter', () => {
					bashLabel.style.display = 'none';
					copyBtn.style.display = '';
				});
				commandBox.addEventListener('mouseleave', () => {
					bashLabel.style.display = '';
					copyBtn.style.display = 'none';
				});
				stepDiv.appendChild(commandTitle);
				stepDiv.appendChild(description);
				stepDiv.appendChild(commandBox);
				mainDiv.appendChild(stepDiv);
			});
			modal.appendChild(mainDiv);
		}

	}

	private async showPostgresUserSetupInstruction(modal: HTMLElement): Promise<void> {

		type CommandStep = {
			title: string;
			description: string;
			command: string;
			commandBoxType?: string;
		};

		const version = this.odooProjectVersion ? this.odooProjectVersion.split(".")[0] : '-user';

		const commands: Record<string, CommandStep[]> = {
			"linux": [
				{
					title: "Check PostgreSQL Version",
					description:
						"Verifies if PostgreSQL is already installed on your system by checking the available version.",
					command: "psql --version",
					commandBoxType: "bash",
				},
				{
					title: "Install PostgreSQL",
					description:
						"Installs PostgreSQL server and client tools required for Odoo to connect and manage the database.",
					command: "sudo apt install postgresql postgresql-client",
					commandBoxType: "bash",
				},
				{
					title: "Switch to PostgreSQL User",
					description:
						"Switches to the default PostgreSQL superuser account (`postgres`) to perform database operations.",
					command: "sudo su - postgres",
					commandBoxType: "bash",
				},
				{
					title: "Create Odoo Database User",
					description:
						`Creates a new PostgreSQL user \`odoo${version}\` with permission to create databases but without superuser or role creation privileges. You will be prompted to set a password.`,
					command:
						`createuser --createdb --username postgres --no-createrole --no-superuser --pwprompt odoo${version}`,
					commandBoxType: "postgres",
				},
				{
					title: "Open PostgreSQL Shell",
					description:
						"Starts the PostgreSQL interactive terminal to run SQL commands.",
					command: "psql",
					commandBoxType: "postgres",
				},
				{
					title: "Grant Superuser Privileges",
					description:
						`Elevates the \`odoo${version}\` user to superuser, allowing Odoo full access to manage databases.`,
					command: `ALTER USER odoo${version} WITH SUPERUSER;`,
					commandBoxType: "psql",
				},
				{
					title: "List All PostgreSQL Users (Optional)",
					description:
						`Displays a list of all PostgreSQL roles/users to verify that \`odoo${version}\` has been created and granted superuser privileges.`,
					command: "\\du",
					commandBoxType: "psql",
				},
				{
					title: "Exit PostgreSQL Shell",
					description:
						"Closes the PostgreSQL interactive terminal and returns to the `postgres` shell.",
					command: "\\q",
					commandBoxType: "psql",
				},
				{
					title: "Exit PostgreSQL User",
					description:
						"Exits the `postgres` user session and returns to your system shell.",
					command: "exit",
					commandBoxType: "postgres",
				},
			],
			"macos": [],
			"windows": [],
		};

		// Remove existing content
		while (modal.firstChild) {
			modal.removeChild(modal.firstChild);
		}

		// Add back button to top left
		const backBtn = AssistaComponents.createBackButton((e) => {
			e.stopPropagation();
			this.renderContent(modal);
		});
		modal.appendChild(backBtn);

		if (commands[this.hostOS].length === 0) {
			const sleepingCat = AssistaComponents.createSvgContainer(this.themeImages.assistaCat);
			const svgImg = sleepingCat.querySelector('img');
			if (svgImg) {
				svgImg.style.width = '190px';
				svgImg.style.height = '190px';
				svgImg.style.display = 'block';
			}
			modal.appendChild(sleepingCat);

			const errorTitle = document.createElement('div');
			errorTitle.id = 'assista-final-step-title';
			errorTitle.className = 'assista-title';
			errorTitle.textContent = 'Oops! There are no data available for your OS yet.';
			errorTitle.style.fontSize = '1.15rem';
			errorTitle.style.textAlign = 'center';
			errorTitle.style.marginBottom = '0.7rem';
			errorTitle.style.marginTop = '0.2rem';
			modal.appendChild(errorTitle);
			return;
		}

		const headerDiv = document.createElement('div');
		headerDiv.style.display = 'flex';
		headerDiv.style.flexDirection = 'column';
		headerDiv.style.alignItems = 'center';
		headerDiv.style.justifyContent = 'flex-start';
		headerDiv.style.width = '100%';
		headerDiv.style.marginBottom = '1.5rem';
		headerDiv.style.flexShrink = '0';


		const title = AssistaComponents.createTypingSubtitle("Create Postgres User for Your Odoo Project", '1.65rem');
		title.style.setProperty('font-size', '1.65rem', 'important');
		title.style.setProperty('font-weight', '700', 'important');

		headerDiv.appendChild(title);

		const subtitle = document.createElement('div');
		subtitle.textContent = 'Create a dedicated PostgreSQL user for your Odoo instance by following these steps:';
		subtitle.style.color = '#999';
		subtitle.style.setProperty('font-weight', '400', 'important');
		subtitle.style.textAlign = 'center';
		subtitle.style.marginBottom = '2.5rem';
		subtitle.style.fontSize = '0.95rem';
		headerDiv.appendChild(subtitle);

		modal.appendChild(headerDiv);

		const mainDiv = document.createElement('div');
		mainDiv.id = 'assista-python-instructions-container';
		mainDiv.style.display = 'flex';
		mainDiv.style.flex = '1 1 auto';
		mainDiv.style.flexDirection = 'column';
		mainDiv.style.justifyContent = 'flex-start';
		mainDiv.style.width = '70%';
		mainDiv.style.marginTop = '2.5rem';
		mainDiv.style.alignItems = 'center';
		mainDiv.style.maxHeight = '70vh';
		mainDiv.style.overflowY = 'auto';
		mainDiv.style.overflowX = 'hidden';
		mainDiv.style.paddingRight = '1rem';

		const style = document.createElement('style');
		style.textContent = `
			#assista-python-instructions-container::-webkit-scrollbar {
				width: 6px; /* width of vertical scrollbar */
			}
			#assista-python-instructions-container::-webkit-scrollbar-track {
				background: #242931ff; /* track color */
				border-radius: 4px;
			}
			#assista-python-instructions-container::-webkit-scrollbar-thumb {
				background: #bc8487; /* thumb color */
				border-radius: 4px;
			}
			#assista-python-instructions-container::-webkit-scrollbar-thumb:hover {
				background: #bd8a8cff; /* hover color */
			}
			`;

		document.head.appendChild(style);

		const instructions = commands[this.hostOS];

		instructions.forEach((step, index) => {
			const stepDiv = document.createElement('div');
			stepDiv.style.padding = '1rem';
			stepDiv.style.marginBottom = '1.5rem';
			stepDiv.style.width = '80%';
			stepDiv.style.display = 'flex';
			stepDiv.style.flexDirection = 'column';
			stepDiv.style.alignItems = 'flex-start';
			stepDiv.style.gap = '0.25rem';

			const commandTitle = AssistaComponents.createSubtitle(step.title);
			commandTitle.style.margin = '0';
			commandTitle.style.setProperty('margin-bottom', '0.25rem', 'important');
			commandTitle.style.textAlign = 'left';
			commandTitle.style.setProperty('font-weight', '700', 'important');
			commandTitle.style.setProperty('font-size', '1.20rem', 'important');
			commandTitle.style.lineHeight = '1.3';

			const description = document.createElement('div');
			description.textContent = step.description;
			description.style.width = '100%';
			description.style.color = '#999';
			description.style.textAlign = 'left';
			description.style.margin = '0';
			description.style.marginTop = '0.25rem';
			description.style.marginBottom = '1.5rem';
			description.style.fontSize = '0.97rem';
			description.style.lineHeight = '1.5';


			const commandBox = document.createElement('div');
			commandBox.textContent = step.command;
			commandBox.style.position = 'relative';
			commandBox.style.width = '100%';
			commandBox.style.backgroundColor = 'rgba(255, 255, 255, 0.05)';
			commandBox.style.padding = '1.25rem 2rem';
			commandBox.style.borderRadius = '6px';
			commandBox.style.fontFamily = `'Ubuntu Mono', monospace`;
			commandBox.style.fontSize = '0.9rem';
			commandBox.style.lineHeight = '1.5';
			commandBox.style.letterSpacing = '0.5px';
			commandBox.style.color = '#999';
			commandBox.style.whiteSpace = 'pre-wrap';
			commandBox.style.wordBreak = 'break-all';
			commandBox.style.userSelect = 'all';

			// Create the label
			const bashLabel = document.createElement('span');
			bashLabel.textContent = step.commandBoxType ? step.commandBoxType : 'bash';
			bashLabel.style.position = 'absolute';
			bashLabel.style.top = '4px';
			bashLabel.style.right = '4px';
			bashLabel.style.background = '#2d2d2d';
			bashLabel.style.color = '#eaeee2ff';
			bashLabel.style.fontSize = '0.75rem';
			bashLabel.style.fontFamily = `'Ubuntu Mono', 'JetBrains Mono', monospace`;
			bashLabel.style.padding = '1.5px 6px';
			bashLabel.style.borderRadius = '4px';

			const copyBtn = document.createElement('span');
			copyBtn.style.display = 'none';
			copyBtn.className = 'codicon codicon-copy';
			copyBtn.title = 'Copy to clipboard';
			copyBtn.style.position = 'absolute';
			copyBtn.style.cursor = 'pointer';
			copyBtn.style.top = '50%';
			copyBtn.style.right = '10px';
			copyBtn.style.transform = 'translateY(-50%)';
			copyBtn.style.background = '#bd8a8cff';
			copyBtn.style.color = '#eaeee2ff';
			copyBtn.style.fontSize = '0.75rem';
			copyBtn.style.fontFamily = `'Ubuntu Mono', 'JetBrains Mono', monospace`;
			copyBtn.style.padding = '13px 13px';
			copyBtn.style.borderRadius = '4px';
			copyBtn.onclick = async () => {
				try {
					const result = await window.vscode?.ipcRenderer?.invoke?.(
						'vscode:copyCommandToClipboard',
						step.command,
					);
					if (result) {
						copyBtn.className = 'codicon codicon-check';
						copyBtn.title = 'Copied!';
						setTimeout(() => {
							copyBtn.className = 'codicon codicon-copy';
							copyBtn.title = 'Copy to clipboard';
						}, 2000);
					}
					else {
						copyBtn.className = 'codicon codicon-error';
						copyBtn.title = 'Something went wrong';
						setTimeout(() => {
							copyBtn.className = 'codicon codicon-copy';
							copyBtn.title = 'Copy to clipboard';
						}, 2000);
					}
				} catch (err) {
					console.error('Failed to copy command to clipboard:', err);
					copyBtn.className = 'codicon codicon-error';
					copyBtn.title = 'Something went wrong';
					setTimeout(() => {
						copyBtn.className = 'codicon codicon-copy';
						copyBtn.title = 'Copy to clipboard';
					}, 2000);
				}
			};
			commandBox.appendChild(bashLabel);
			commandBox.appendChild(copyBtn);
			commandBox.addEventListener('mouseenter', () => {
				console.log('hovered');
				bashLabel.style.display = 'none';
				copyBtn.style.display = '';
			});
			commandBox.addEventListener('mouseleave', () => {
				console.log('blurred');
				bashLabel.style.display = '';
				copyBtn.style.display = 'none';
			});
			stepDiv.appendChild(commandTitle);
			stepDiv.appendChild(description);
			stepDiv.appendChild(commandBox);
			mainDiv.appendChild(stepDiv);
		});
		modal.appendChild(mainDiv);

	}

	private getPythonVersion(odooVersion: string): Record<string, string> {
		if (!this.hostOS) return {};
		if (!Object.keys(this.pythonVersionMap[this.hostOS]).includes(odooVersion)) return {};
		const versionKey = odooVersion as '18.0' | '17.0' | '16.0' | '15.0' | '14.0';
		let version = this.pythonVersionMap[this.hostOS][versionKey] || [];
		return version.reduce((acc, version) => {
			acc[`Python ${version}`] = version;
			return acc;
		}, {} as Record<string, string>);

	}

}



export const assistaSettingsOverlayService = new AssistaSettingsOverlayService();

class AssistaSettingsStartupContribution implements IWorkbenchContribution {
	static readonly ID = 'workbench.contrib.assistaSettingsStartup';

	constructor(
		@IInstantiationService instantiationService: IInstantiationService,
		@IWorkspaceContextService contextService: IWorkspaceContextService,
		@IEditorService editorService: IEditorService,
		@IStorageService storageService: IStorageService
	) {
		// Update the overlay service with the instantiation and storage services
		(assistaSettingsOverlayService as any).instantiationService = instantiationService;
		(assistaSettingsOverlayService as any).storageService = storageService;

		const isEmptyWorkspace = contextService.getWorkbenchState() === WorkbenchState.EMPTY;
		const onboardingCompleted = storageService.get('assista.onboardingCompleted', StorageScope.APPLICATION) === 'true';

		console.log('[Assista DEBUG] onboardingCompleted:', onboardingCompleted);
		console.log('[Assista DEBUG] isEmptyWorkspace:', isEmptyWorkspace);

		assistaSettingsOverlayService.debugLog(`Onboarding completed: ${onboardingCompleted}, Workspace empty: ${isEmptyWorkspace}`);
		console.log(`[Assista] Onboarding completed: ${onboardingCompleted}, Workspace empty: ${isEmptyWorkspace}`);

		// Create immediate loading modal immediately
		this.createPreWorkbenchModal();

		if (!onboardingCompleted) {
			console.log('[Assista DEBUG] Will show modal at step 0 (onboarding not completed)');
			// Not completed: show modal from step 0
			assistaSettingsOverlayService.step = 0;
			// Start checking for workbench to show modal
			setTimeout(() => assistaSettingsOverlayService.checkAndShowModal(), 100);
		} else if (isEmptyWorkspace) {
			console.log('[Assista DEBUG] Will show modal at step 1 (onboarding completed, workspace empty)');
			// Onboarding completed, but no workspace: show modal at final step
			assistaSettingsOverlayService.step = 1;
			assistaSettingsOverlayService.debugLog('Onboarding completed and no workspace open: will show modal at step 1');
			console.log('[Assista] Onboarding completed and no workspace open: will show modal at step 1');
			// Start checking for workbench to show modal
			setTimeout(() => assistaSettingsOverlayService.checkAndShowModal(), 100);
		} else {
			console.log('[Assista DEBUG] Not showing modal (onboarding completed, workspace open)');
			assistaSettingsOverlayService.debugLog('Onboarding completed and workspace open: not showing modal');
			console.log('[Assista] Onboarding completed and workspace open: not showing modal');
			// Remove immediate loading modal if not needed
			this.removePreWorkbenchModal();
		}
	}

	private createPreWorkbenchModal(): void {
		// Create plain immediate loading modal with centered loading text
		const immediateModal = document.createElement('div');
		immediateModal.id = 'assista-immediate-loading-modal';
		immediateModal.style.cssText = `
			position: fixed;
			top: 0;
			left: 0;
			width: 100vw;
			height: 100vh;
			background: linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 50%, #1a1a1a 100%);
			z-index: 9999;
			display: flex;
			align-items: center;
			justify-content: center;
		`;

		// Create loading text
		const loadingText = document.createElement('div');
		loadingText.style.cssText = `
			color: #d09c9e;
			font-size: 1.2rem;
			font-weight: 500;
		`;
		loadingText.textContent = 'Loading...';

		// Add loading text to modal
		immediateModal.appendChild(loadingText);

		// Add to body immediately
		document.body.appendChild(immediateModal);

		// Store reference for later removal
		(assistaSettingsOverlayService as any).immediateLoadingModal = immediateModal;
	}

	private removePreWorkbenchModal(): void {
		const immediateModal = document.getElementById('assista-immediate-loading-modal');
		if (immediateModal) {
			immediateModal.remove();
		}
	}
}

registerWorkbenchContribution2(
	AssistaSettingsStartupContribution.ID,
	AssistaSettingsStartupContribution,
	WorkbenchPhase.BlockStartup
);

