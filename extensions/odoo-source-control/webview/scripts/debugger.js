// Debugger section HTML template and handlers
function getDebuggerHTML() {
  return `<form class="form-section" id="debuggerForm">
    <h2>Configure Odoo Debugger</h2>
    <div class="form-row">
      <label>Python Path</label>
      <input type="text" name="pythonPath" placeholder="e.g. /usr/bin/python3" required />
      <div class="form-description">Path to Python executable for Odoo</div>
    </div>
    <div class="form-row">
      <label>Odoo-bin Path</label>
      <input type="text" name="odooBinPath" placeholder="e.g. /path/to/odoo/odoo-bin" required />
      <div class="form-description">Path to your Odoo installation executable</div>
    </div>
    <div class="form-row">
      <label>Odoo Configuration Path</label>
      <input type="text" name="confPath" placeholder="e.g. /path/to/odoo.conf" required />
      <div class="form-description">Path to your Odoo configuration file</div>
    </div>
    <div class="form-checkbox">
      <input type="checkbox" name="devReload" id="devReload" />
      <label for="devReload">Enable development mode (--dev=reload,qweb,xml,assets)</label>
    </div>
    <div class="button-group">
      <button type="button" class="button-secondary">Test Configuration</button>
      <button type="submit">Save Configuration</button>
    </div>
  </form>`;
}

function initializeDebuggerSection() {
  const form = document.getElementById('debuggerForm');
  vscode.postMessage({ type: 'getDebuggerConfig' });
  
  form.onsubmit = function (e) {
    e.preventDefault();
    const data = Object.fromEntries(Array.from(new window.FormData(form)));
    data.devReload = !!form.querySelector('input[name="devReload"]').checked;
    showStatus('Saving configuration...', 'info');
    vscode.postMessage({ type: 'configureDebugger', ...data });
  };
  
  form.querySelector('.button-secondary').onclick = function () {
    const pythonPath = form.querySelector('input[name="pythonPath"]').value;
    const odooBinPath = form.querySelector('input[name="odooBinPath"]').value;
    const confPath = form.querySelector('input[name="confPath"]').value;
    if (pythonPath && odooBinPath) {
      showStatus('Testing configuration...', 'info');
      vscode.postMessage({ type: 'testDebuggerConfig', pythonPath, odooBinPath, confPath });
    } else {
      showStatus('Please fill in Python and Odoo paths first', 'warning');
    }
  };

  // Show venv suggestions as autocomplete while typing
  const pythonInput = form.querySelector('input[name="pythonPath"]');
  let venvDropdown = null;
  const requestVenvs = debounce(function () {
    vscode.postMessage({ type: 'listVenvs' });
  }, 200);
  pythonInput.addEventListener('input', function () {
    requestVenvs();
  });

  // Show .conf file suggestions as autocomplete while typing
  const confPathInput = form.querySelector('input[name="confPath"]');
  let confDropdown = null;
  const requestConfs = debounce(function () {
    vscode.postMessage({ type: 'listConfs' });
  }, 200);
  confPathInput.addEventListener('input', function () {
    requestConfs();
  });

  // Handle dropdown interactions
  window.addEventListener('message', event => {
    const message = event.data;
    if (message && message.type === 'venvList') {
      if (venvDropdown) venvDropdown.remove();
      const inputValue = pythonInput.value.trim().toLowerCase();
      const filteredVenvs = message.venvs.filter(venv =>
        venv.toLowerCase().includes(inputValue)
      );
      if (filteredVenvs.length === 0) return;
      venvDropdown = document.createElement('div');
      venvDropdown.className = 'venv-dropdown';
      venvDropdown.style.width = pythonInput.offsetWidth + 'px';
      // Position below the input
      const rect = pythonInput.getBoundingClientRect();
      venvDropdown.style.left = (rect.left + window.scrollX) + 'px';
      venvDropdown.style.top = (rect.bottom + window.scrollY) + 'px';
      filteredVenvs.forEach(venv => {
        const item = document.createElement('div');
        item.textContent = venv;
        item.addEventListener('mousedown', function (e) {
          e.preventDefault();
          pythonInput.value = venv;
          venvDropdown.remove();
          venvDropdown = null;
        });
        venvDropdown.appendChild(item);
      });
      document.body.appendChild(venvDropdown);
    }

    if (message && message.type === 'confList') {
      if (confDropdown) confDropdown.remove();
      const inputValue = confPathInput.value.trim().toLowerCase();
      const filteredConfs = message.confFiles.filter(conf =>
        conf.toLowerCase().includes(inputValue)
      );
      if (filteredConfs.length === 0) return;
      confDropdown = document.createElement('div');
      confDropdown.className = 'conf-dropdown';
      confDropdown.style.width = confPathInput.offsetWidth + 'px';
      // Position below the input
      const rect = confPathInput.getBoundingClientRect();
      confDropdown.style.left = (rect.left + window.scrollX) + 'px';
      confDropdown.style.top = (rect.bottom + window.scrollY) + 'px';
      filteredConfs.forEach(conf => {
        const item = document.createElement('div');
        item.textContent = conf;
        item.addEventListener('mousedown', function (e) {
          e.preventDefault();
          confPathInput.value = conf;
          confDropdown.remove();
          confDropdown = null;
        });
        confDropdown.appendChild(item);
      });
      document.body.appendChild(confDropdown);
    }
  });

  document.addEventListener('click', function (e) {
    if (venvDropdown && !pythonInput.contains(e.target) && !venvDropdown.contains(e.target)) {
      venvDropdown.remove();
      venvDropdown = null;
    }
    if (confDropdown && !confPathInput.contains(e.target) && !confDropdown.contains(e.target)) {
      confDropdown.remove();
      confDropdown = null;
    }
  });
}