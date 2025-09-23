// Utility functions shared across all sections
const vscode = acquireVsCodeApi();
console.log('[Webview] Script loaded.');

// Debounce utility
function debounce(fn, delay) {
    let timer = null;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}

// Show status messages
function showStatus(message, type) {
    const existingStatus = document.querySelector('.status-indicator');
    if (existingStatus) {
        existingStatus.remove();
    }
    const statusDiv = document.createElement('div');
    statusDiv.className = 'status-indicator ' + type;
    statusDiv.textContent = message;
    const contentArea = document.getElementById('content-area');
    if (contentArea) contentArea.appendChild(statusDiv);
    if (type === 'info') {
        setTimeout(() => {
            if (statusDiv.parentNode) {
                statusDiv.remove();
            }
        }, 3000);
    }
}

// Python/Odoo wheels support matrix (minor versions)
function getSupportedMinorsForOdoo(odooVersion) {
    const SUPPORTED = {
        '14.0': ['3.8', '3.10'],
        '15.0': ['3.8', '3.10', '3.12'],
        '16.0': ['3.8', '3.10', '3.12'],
        '17.0': ['3.10', '3.12'],
        '18.0': ['3.10', '3.12'],
        '19.0': ['3.10', '3.12','3.13'],
    };
    return SUPPORTED[odooVersion] || null; // null => unknown/no check
}

function extractMinorFromText(text) {
    if (!text) return null;
    const m = text.match(/Python\s+(\d+\.\d+)/);
    return m ? m[1] : null;
}

function updatePythonCompatibilityWarning() {
    const warningDiv = document.getElementById('pythonCompatWarning');
    const warningTextSpan = document.getElementById('pythonCompatWarningText');
    if (!warningDiv || !warningTextSpan) return;

    // Determine currently visible form section
    let form = document.getElementById('pullForm');
    if (!form || form.style.display === 'none') {
        form = document.getElementById('venvOnlyForm');
    }
    if (!form || form.style.display === 'none') return;

    // In both forms the select/share same IDs (unique in DOM)
    const odooVersionSelect = form.querySelector('select[name="odooVersion"]');
    const pythonPathSelect = form.querySelector('#pythonPathSelect');

    // Reset/hide by default
    warningDiv.style.display = 'none';
    warningTextSpan.textContent = '';

    if (!odooVersionSelect || !pythonPathSelect) return;

    const odooVersion = odooVersionSelect.value;
    const supported = getSupportedMinorsForOdoo(odooVersion);
    if (!supported) return;

    const selectedOption = pythonPathSelect.options[pythonPathSelect.selectedIndex];
    if (!selectedOption) return;
    const pythonMinor = extractMinorFromText(selectedOption.textContent || '');
    if (!pythonMinor) return;

    if (!supported.includes(pythonMinor)) {
        warningTextSpan.textContent = `Odoo does not recommend using Python ${pythonMinor} for Odoo ${odooVersion}. Recommended versions: ${supported.join(', ')}.`;
        warningDiv.style.display = '';
    }
}

function togglePythonOptions(source) {
    const fromSection = source || 'pull';
    const createVenvCheckbox = document.getElementById('createVenv');
    const pythonPathRow = document.getElementById('pythonPathRow');
    const odooVersionSelect = document.querySelector('select[name="odooVersion"]');
    const pythonPathSelect = document.getElementById('pythonPathSelect');

    if (createVenvCheckbox && pythonPathRow && odooVersionSelect) {
        if (createVenvCheckbox.checked && odooVersionSelect.value) {
            pythonPathRow.style.display = 'block';

            // Clear existing options
            pythonPathSelect.innerHTML = '<option value="">Loading Python versions...</option>';

            // Request Python versions from extension
            vscode.postMessage({ type: 'listPythonVersions' });
        } else {
            pythonPathRow.style.display = 'none';
        }
    } else if (fromSection === 'venvOnly') {
        const odooVersionSelectVenv = document.querySelector('select[name="odooVersion"]');
        const pythonPathSelectVenv = document.getElementById('pythonPathSelect');
        if (odooVersionSelectVenv && pythonPathSelectVenv) {
            // Clear existing options
            pythonPathSelectVenv.innerHTML = '<option value="">Loading Python versions...</option>';
            // Request Python versions from extension
            vscode.postMessage({ type: 'listPythonVersions' });
        }
    }
}

function togglePythonVersionField(odooVersion) {
    // Trigger Python options update when Odoo version changes
    const createVenvCheckbox = document.getElementById('createVenv');
    if (createVenvCheckbox && createVenvCheckbox.checked) {
        togglePythonOptions();
    }
    // Re-evaluate compatibility when Odoo version changes
    updatePythonCompatibilityWarning();
}

function toggleAdvancedFields() {
    const advancedFields = document.getElementById('advancedFields');
    const advancedToggle = document.querySelector('.advanced-toggle');
    const advancedIcon = document.getElementById('advancedIcon');

    if (advancedFields.style.display === 'none') {
        advancedFields.style.display = 'block';
        advancedToggle.classList.add('expanded');
    } else {
        advancedFields.style.display = 'none';
        advancedToggle.classList.remove('expanded');
    }
}