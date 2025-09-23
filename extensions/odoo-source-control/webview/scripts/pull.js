// Pull Odoo Source section HTML template and handlers
function getPullHTML() {
  return `<form class="form-section" id="pullForm">
    <h2>Pull Odoo Source Code</h2>
    <div class="form-grid">
      <div class="form-row">
        <label>Odoo Version</label>
        <select name="odooVersion" required onchange="togglePythonVersionField(this.value)">
          <option value="">Select Version</option>
          <option value="19.0">19.0</option>
          <option value="18.0">18.0</option>
          <option value="17.0">17.0</option>
          <option value="16.0">16.0</option>
          <option value="15.0">15.0</option>
          <option value="14.0">14.0</option>
          <option value="13.0">13.0</option>
          <option value="12.0">12.0</option>
        </select>
      </div>
    </div>
    <div class="form-row">
      <label>Target Directory</label>
      <div class="input-with-button">
        <input type="text" name="targetDir" placeholder="/path/to/target/folder" required />
        <button type="button" class="browse-button" title="Browse Directory">
          <span class="codicon codicon-folder-opened"></span>
        </button>
      </div>
      <div class="form-description">Directory where Odoo source code will be cloned</div>
    </div>
    <div class="form-checkbox">
      <input type="checkbox" name="createVenv" id="createVenv" checked onchange="togglePythonOptions()" />
      <div class="checkbox-label-desc">
        <label for="createVenv">Setup virtual environment</label>
        <div class="form-description">Setup virtual environment with all required packages</div>
      </div>
    </div>
    <div class="form-row" id="pythonPathRow" style="display: none; margin-left: 24px;">
      <label>Python Path</label>
      <select name="pythonPath" id="pythonPathSelect" style="margin-top: 8px;"></select>
      <div id="pythonCompatWarning" class="form-description" style="display:none; margin-top: 8px; color: #f44336;">
        <span id="pythonCompatWarningText"></span>
      </div>
      <div class="form-description" style="margin-top: 8px;">Choose system python path for creating virtual environment</div>
      <div class="form-description" style="margin-top: 8px; color: #ff9800;">
        <span class="codicon codicon-warning"></span>
        <span>
          Ensure you have installed the required system dependencies for Python virtual environments 
          and basic Odoo installation (e.g., <code>python3-dev</code>, <code>build-essential</code>, <code>libxml2-dev</code>, etc.).
        </span>
        <br/>
        <br/>
        <a href="https://docs.cybrosys.com/assista-ide/prerequisites#odoo-setup-prerequisites" 
          target="_blank" 
          title="Opens the official Assista documentation in a new tab" 
          style="color:#3794ff; text-decoration:none; display:inline-flex; align-items:center; gap:4px;">
          View full documentation 
          <span class="codicon codicon-link-external" style="font-size:12px;"></span>
        </a>
      </div>
    </div>
    <div class="form-checkbox">
      <input type="checkbox" name="openInVscode" id="openInVscode" checked />
      <div class="checkbox-label-desc">
        <label for="openInVscode">Open folder in Assista after pull</label>
        <div class="form-description">If checked, the folder will be opened in the current Assista window after pulling the source code.</div>
      </div>
    </div>
    <div class="button-group">
      <button type="submit">Setup Odoo Environment</button>
    </div>
  </form>`;
}

function initializePullSection() {
  const form = document.getElementById('pullForm');

  // Initialize Python version field visibility
  const odooVersionSelect = form.querySelector('select[name="odooVersion"]');
  const createVenvCheckbox = form.querySelector('input[name="createVenv"]');

  // Initialize the venv options visibility
  if (odooVersionSelect && createVenvCheckbox) {
    togglePythonOptions();
  }

  form.onsubmit = function (e) {
    e.preventDefault();
    const data = Object.fromEntries(Array.from(new window.FormData(form)));
    // Convert checkbox value to boolean
    data.createVenv = !!form.querySelector('input[name="createVenv"]').checked;
    data.openInVscode = !!form.querySelector('input[name="openInVscode"]').checked;
    showStatus('Setting up Odoo environment...', 'info');
    console.log('[Webview] Pull form data:', data);
    
    vscode.postMessage({ type: 'pullOdooSource', ...data });
  };

  // Handle the embedded browse button
  const browseButton = form.querySelector('.browse-button');
  if (browseButton) {
    browseButton.onclick = function () {
      vscode.postMessage({ type: 'browseDirectory' });
    };
  }

  // Listen for directory selection response
  window.addEventListener('message', event => {
    const message = event.data;
    if (message && message.type === 'directorySelected') {
      const targetDirInput = form.querySelector('input[name="targetDir"]');
      if (targetDirInput) {
        targetDirInput.value = message.path;
      }
    }
  });
}