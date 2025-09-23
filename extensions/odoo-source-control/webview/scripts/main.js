// Main script that handles navigation and message listeners
function showContent(section, btn) {
  document.querySelectorAll('.sidebar button').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  
  let html = '';
  
  if (section === 'debugger') {
    html = getDebuggerHTML();
  } else if (section === 'pull') {
    html = getPullHTML();
  } else if (section === 'conf') {
    html = getConfHTML();
  } else if (section === 'venvOnly') {
    html = getVenvOnlyHTML();
  }
  
  document.getElementById('content-area').innerHTML = html;
  
  // Initialize section-specific handlers
  if (section === 'debugger') {
    initializeDebuggerSection();
  } else if (section === 'pull') {
    initializePullSection();
  } else if (section === 'conf') {
    initializeConfSection();
  } else if (section === 'venvOnly') {
    initializeVenvOnlySection();
  }
}

// Initialize on page load
window.addEventListener('DOMContentLoaded', function () {
  document.querySelectorAll('.sidebar button').forEach(function (btn) { 
    btn.classList.remove('active'); 
  });
  document.getElementById('confBtn').classList.add('active');
  showContent('conf', document.getElementById('confBtn'));
});

// Listen for status messages from the extension host
window.addEventListener('message', event => {
  const message = event.data;
  console.log('Message received in webview:', message);
  
  if (message && message.type === 'status') {
    showStatus(message.message, 'info');
  }
  
  if (message && message.type === 'pythonVersionsList') {
    const pythonPathSelect = document.getElementById('pythonPathSelect');
    if (pythonPathSelect) {
      // Clear existing options
      pythonPathSelect.innerHTML = '';

      if (message.pythonVersions && message.pythonVersions.length > 0) {
        // Add default option
        pythonPathSelect.innerHTML += '<option value="">Select Python version</option>';

        // Add each Python version
        message.pythonVersions.forEach(function (pythonInfo) {
          const option = document.createElement('option');
          option.value = pythonInfo.path;
          option.textContent = `Python ${pythonInfo.version} (${pythonInfo.path})`;
          pythonPathSelect.appendChild(option);
        });
      } else {
        pythonPathSelect.innerHTML = '<option value="">No Python versions found</option>';
      }
      // Always attach compatibility checker in both sections
      pythonPathSelect.removeEventListener('change', updatePythonCompatibilityWarning); // Prevent duplicates
      pythonPathSelect.addEventListener('change', updatePythonCompatibilityWarning);
      updatePythonCompatibilityWarning();
    }
  }
  
  if (message && message.type === 'debuggerConfig') {
    console.log('debuggerConfig message received:', message);
    const form = document.getElementById('debuggerForm');
    console.log('Form element:', form);
    if (form) {
      const pythonPathInput = form.querySelector('input[name="pythonPath"]');
      const odooBinPathInput = form.querySelector('input[name="odooBinPath"]');
      const confPathInput = form.querySelector('input[name="confPath"]');
      const devReloadInput = form.querySelector('input[name="devReload"]');
      console.log('Inputs:', pythonPathInput, odooBinPathInput, confPathInput);

      if (pythonPathInput) pythonPathInput.value = message.pythonPath || '';
      if (odooBinPathInput) odooBinPathInput.value = message.odooBinPath || '';
      if (confPathInput) confPathInput.value = message.confPath || '';
      if (devReloadInput) devReloadInput.checked = !!message.devReload;

      if (pythonPathInput && odooBinPathInput && confPathInput) {
        console.log('Set values:', pythonPathInput.value, odooBinPathInput.value, confPathInput.value);
      }
    }
  }
  
  if (message && message.type === 'testDebuggerConfigResult') {
    // Remove previous result if any
    const oldResult = document.getElementById('test-config-result');
    if (oldResult) oldResult.remove();
    // Find the debugger form and button group
    const form = document.getElementById('debuggerForm');
    if (form) {
      const btnGroup = form.querySelector('.button-group');
      if (btnGroup) {
        // Create result container
        const resultDiv = document.createElement('div');
        resultDiv.id = 'test-config-result';
        resultDiv.style.marginTop = '16px';
        // Build result HTML
        const results = message.results;
        let html = '<div style="font-size:13px;"><b>Test Results:</b><ul style="padding-left:18px;">';
        if (results.python) {
          html += `<li style="color:${results.python.success ? 'limegreen' : 'red'};">Python: ${results.python.message}</li>`;
        }
        if (results.odoo) {
          html += `<li style="color:${results.odoo.success ? 'limegreen' : 'red'};">Odoo-bin: ${results.odoo.message}</li>`;
        }
        if (results.conf) {
          html += `<li style="color:${results.conf.success ? 'limegreen' : 'red'};">Config: ${results.conf.message}</li>`;
        }
        html += '</ul></div>';
        resultDiv.innerHTML = html;
        btnGroup.parentNode.insertBefore(resultDiv, btnGroup.nextSibling);
      }
    }
  }
  
  if (message && message.type === 'showDebugger') {
    // Find the debugger button and simulate a click
    const debuggerBtn = document.getElementById('debuggerBtn');
    if (debuggerBtn) {
      showContent('debugger', debuggerBtn);
    }
  }
});