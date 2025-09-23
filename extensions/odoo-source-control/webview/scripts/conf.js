// Configuration section HTML template and handlers
function getConfHTML() {
  return `<form class="form-section" id="confForm">
    <h2>Create Odoo Configuration</h2>
    <div class="form-row">
      <label for="confFileDropdown">Odoo Configuration File</label>
      <select id="confFileDropdown" name="selectedConf" style="width:100%">
        <option value="" disabled selected>Loading...</option>
      </select>
      <div class="form-description">Select an existing .conf file or create a new one</div>
    </div>
    <div class="form-row" id="newConfNameRow" style="display:none;">
      <label for="newConfName">Enter Odoo conf file name</label>
      <input type="text" id="newConfName" name="newConfName" placeholder="odoo.conf" value="odoo.conf" required />
      <div class="form-description">Enter the name for the new configuration file (default: odoo.conf)</div>
    </div>
    <div class="form-grid">
      <div class="form-row">
        <label>Admin Password</label>
        <input type="password" name="adminPassword" placeholder="Admin password (for db creation)" />
      </div>
      <div class="form-row">
         <label>Database Name</label>
         <input type="text" name="dbName" placeholder="odoo_db (leave blank to skip)"/>
      </div>
      <div class="form-row">
        <label>Database Port</label>
        <input type="number" name="dbPort" placeholder="5432" value="5432" min="1" max="65535" />
      </div>
      <div class="form-row">
        <label>XMLRPC Port</label>
        <input type="number" name="xmlrpc_port" placeholder="8069" value="8069" min="1" max="65535" />
      </div>
      <div class="form-row">
        <label>HTTP Port</label>
        <input type="number" name="http_port" placeholder="8069" value="8069" min="1" max="65535" />
      </div>
    </div>
    <div class="form-row">
      <label>Database Host</label>
      <input type="text" name="dbHost" placeholder="localhost" value="localhost" required />
    </div>
    <div class="form-grid">
      <div class="form-row">
        <label>Database User</label>
        <input type="text" name="dbUser" placeholder="odoo" required />
      </div>
      <div class="form-row">
        <label>Database Password</label>
        <input type="password" name="dbPassword" placeholder="Password" required />
      </div>
    </div>
    <div class="form-row">
      <label>Addons Path</label>
      <textarea name="addons" placeholder="./custom_addons,../enterprise (leave blank to skip)" rows="3"></textarea>
      <div class="form-description">Comma-separated list of addon paths</div>
    </div>

    <!-- Advanced Fields Toggle -->
    <div class="advanced-toggle" onclick="toggleAdvancedFields()">
      <span>Advanced Fields</span>
      <span class="codicon codicon-chevron-down" id="advancedIcon"></span>
    </div>

    <!-- Advanced Fields Section -->
    <div class="advanced-fields" id="advancedFields" style="display: none;">
      <div class="form-grid">
        <div class="form-row">
          <label>Log File</label>
          <input type="text" name="logfile" placeholder="/var/log/odoo/odoo.log (leave blank to skip)" />
        </div>
      <!-- Developer Options -->
      <div class="form-checkbox">
        <input type="checkbox" name="devMode" id="devMode" />
        <label for="devMode">Enable debug logging (--log-level=debug)</label>
      </div>
      <div class="form-row">
        <label>Proxy Mode</label>
        <select name="proxyMode">
          <option value="">Select (leave blank to skip)</option>
          <option value="True">True</option>
          <option value="False">False</option>
        </select>
      </div>
      <div class="form-row">
        <label>Max Cron Threads</label>
        <input type="number" name="maxCronThreads" value="2" min="0" placeholder="2 (leave blank to skip)" />
      </div>

      <!-- Optional Fields -->
      <div class="form-grid">
        <div class="form-row">
          <label>Workers</label>
          <input type="number" name="workers" value="0" min="0" placeholder="0 (leave blank to skip)" />
        </div>
        <div class="form-row">
          <label>Limit Memory Soft (MB)</label>
          <input type="number" name="limitMemorySoft" placeholder="RAM MB (e.g. 2048) (leave blank to skip)" />
        </div>
        <div class="form-row">
          <label>Limit Memory Hard (MB)</label>
          <input type="number" name="limitMemoryHard" placeholder="RAM MB (e.g. 2560) (leave blank to skip)" />
        </div>
      </div>
      </div>
    </div>
    <div class="button-group">
      <button type="submit">Save Configuration</button>
    </div>
  </form>`;
}

function initializeConfSection() {
  const form = document.getElementById('confForm');
  
  // Conf file dropdown logic
  const confFileDropdown = form.querySelector('#confFileDropdown');
  const newConfNameRow = form.querySelector('#newConfNameRow');
  vscode.postMessage({ type: 'listConfs' });
  
  window.addEventListener('message', function confDropdownListener(event) {
    const message = event.data;
    if (message && message.type === 'confList' && confFileDropdown) {
      // Remove all options
      confFileDropdown.innerHTML = '';
      confFileDropdown.innerHTML += '<option value="__create_new__">Create new Odoo conf file...</option>';
      if (message.confFiles.length === 0) {
        confFileDropdown.innerHTML += '<option value="" disabled>No .conf files found</option>';
      } else {
        message.confFiles.forEach(function (conf) {
          confFileDropdown.innerHTML += `<option value="${conf}">${conf}</option>`;
        });
      }
      // Select defaultConfPath if present
      if (message.defaultConfPath) {
        const idx = message.confFiles.findIndex(f => f === message.defaultConfPath);
        if (idx !== -1) {
          confFileDropdown.selectedIndex = idx + 1; // +1 for the create new option
        } else {
          confFileDropdown.selectedIndex = 0;
        }
      } else {
        confFileDropdown.selectedIndex = 0;
      }
      // Always trigger change event after setting selection
      setTimeout(() => confFileDropdown.dispatchEvent(new Event('change')), 0);
    }
  }, { once: true });
  
  confFileDropdown.addEventListener('change', function () {
    // Always check and show/hide the new conf name row
    if (confFileDropdown.value === '__create_new__') {
      newConfNameRow.style.display = '';
      // Clear all form fields
      form.querySelector('input[name="adminPassword"]').value = '';
      form.querySelector('input[name="dbName"]').value = '';
      form.querySelector('input[name="xmlrpc_port"]').value = '';
      form.querySelector('input[name="http_port"]').value = '';
      form.querySelector('input[name="dbPort"]').value = '';
      form.querySelector('input[name="dbHost"]').value = '';
      form.querySelector('input[name="dbUser"]').value = '';
      form.querySelector('input[name="dbPassword"]').value = '';
      form.querySelector('textarea[name="addons"]').value = '';
      form.querySelector('input[name="logfile"]').value = '';
      form.querySelector('select[name="proxyMode"]').value = '';
      form.querySelector('input[name="maxCronThreads"]').value = '';
      form.querySelector('input[name="workers"]').value = '';
      form.querySelector('input[name="limitMemorySoft"]').value = '';
      form.querySelector('input[name="limitMemoryHard"]').value = '';
      form.querySelector('input[name="devMode"]').checked = false;
    } else {
      newConfNameRow.style.display = 'none';
      // Fetch and prefill conf values
      if (confFileDropdown.value) {
        vscode.postMessage({ type: 'readConfFile', path: confFileDropdown.value });
      }
    }
  });
  
  // Listen for confFileData and prefill fields
  window.addEventListener('message', function confFileDataListener(event) {
    const message = event.data;
    if (message && message.type === 'confFileData' && message.data) {
      // Prefill form fields with conf values
      const data = message.data;
      if (form) {
        // Only set value if present in conf file, otherwise blank
        form.querySelector('input[name="adminPassword"]').value = data.admin_passwd !== undefined ? data.admin_passwd : '';
        form.querySelector('input[name="dbName"]').value = data.db_name !== undefined ? data.db_name : '';
        form.querySelector('input[name="xmlrpc_port"]').value = data.xmlrpc_port !== undefined ? data.xmlrpc_port : '';
        form.querySelector('input[name="http_port"]').value = data.http_port !== undefined ? data.http_port : '';
        form.querySelector('input[name="dbHost"]').value = data.db_host !== undefined ? data.db_host : '';
        form.querySelector('input[name="dbPort"]').value = data.db_port !== undefined ? data.db_port : '';
        form.querySelector('input[name="dbUser"]').value = data.db_user !== undefined ? data.db_user : '';
        form.querySelector('input[name="dbPassword"]').value = data.db_password !== undefined ? data.db_password : '';
        form.querySelector('textarea[name="addons"]').value = data.addons_path !== undefined ? data.addons_path : '';
        form.querySelector('input[name="logfile"]').value = data.logfile !== undefined ? data.logfile : '';
        form.querySelector('select[name="proxyMode"]').value = data.proxy_mode !== undefined ? data.proxy_mode : '';
        form.querySelector('input[name="maxCronThreads"]').value = data.max_cron_threads !== undefined ? data.max_cron_threads : '';
        form.querySelector('input[name="workers"]').value = data.workers !== undefined ? data.workers : '';
        form.querySelector('input[name="limitMemorySoft"]').value = data.limit_memory_soft !== undefined ? data.limit_memory_soft : '';
        form.querySelector('input[name="limitMemoryHard"]').value = data.limit_memory_hard !== undefined ? data.limit_memory_hard : '';
        // Advanced checkboxes
        form.querySelector('input[name="devMode"]').checked = (data['dev'] === 'all' || data['dev'] === 'True' || data['dev'] === '1') ? true : false;
      }
    }
  });
  
  form.onsubmit = function (e) {
    e.preventDefault();
    const data = Object.fromEntries(Array.from(new window.FormData(form)));
    // If an existing conf file is selected, send its path as updateConfPath
    if (confFileDropdown && confFileDropdown.value && confFileDropdown.value !== '__create_new__') {
      data.updateConfPath = confFileDropdown.value;
    }
    // If creating a new conf file, send the custom file name as confFileName
    if (confFileDropdown && confFileDropdown.value === '__create_new__') {
      data.confFileName = form.querySelector('input[name="newConfName"]').value || 'odoo.conf';
    }
    showStatus('Creating Odoo configuration...', 'info');
    vscode.postMessage({ type: 'createOdooConf', ...data });
  };
  
  if (form.querySelector('.button-secondary')) {
    form.querySelector('.button-secondary').onclick = function () {
      vscode.postMessage({ type: 'loadConfigTemplate' });
    };
  }
}