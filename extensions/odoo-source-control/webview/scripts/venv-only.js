// Virtual Environment Only section HTML template and handlers
function getVenvOnlyHTML() {
  return `<form class="form-section" id="venvOnlyForm">
    <h2>Setup Only Python Virtual Environment</h2>
    <div class="form-grid">
      <div class="form-row">
        <label>Odoo Version</label>
        <select name="odooVersion" required onchange="togglePythonOptions('venvOnly')">
          <option value="">Select Version</option>
          <option value="19.0">19.0</option>
          <option value="18.0">18.0</option>
          <option value="17.0">17.0</option>
          <option value="16.0">16.0</option>
          <option value="15.0">15.0</option>
          <option value="14.0">14.0</option>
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
      <div class="form-description">Directory where the virtual environment will be created (a subfolder 'venv' will be added).</div>
    </div>
    <div class="form-row" id="pythonPathRow">
      <label>Python Path</label>
      <select name="pythonPath" id="pythonPathSelect" style="margin-top: 8px;">
        <option value="" disabled selected>Select Odoo version first</option>  
      </select>
      <div id="pythonCompatWarning" class="form-description" style="display:none; margin-top: 8px; color: #f44336;">
        <span id="pythonCompatWarningText"></span>
      </div>
      <div class="form-description" style="margin-top: 8px;">Choose system python path for virtual environment creation</div>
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
    <div class="button-group">
      <button type="submit">Create Virtual Environment Only</button>
    </div>
  </form>`;
}

function initializeVenvOnlySection() {
  const form = document.getElementById('venvOnlyForm');

  // Initialize Python version field visibility
  const odooVersionSelect = form.querySelector('select[name="odooVersion"]');

  if (odooVersionSelect) {
    togglePythonOptions('venvOnly');
  }

  form.onsubmit = function (e) {
    e.preventDefault();
    const data = Object.fromEntries(Array.from(new window.FormData(form)));
    showStatus('Creating virtual environment...', 'info');
    console.log('[Webview] VenvOnly form data:', data);

    vscode.postMessage({ type: 'createVenvOnly', ...data });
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