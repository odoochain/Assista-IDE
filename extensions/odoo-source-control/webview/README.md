# Webview Structure

This directory contains the modular webview components for the Odoo Source Control extension.

## File Structure

```
webview/
├── index.html          # Main HTML template with navigation
├── styles/
│   └── main.css        # All CSS styles
└── scripts/
    ├── utils.js        # Shared utility functions
    ├── main.js         # Main navigation and message handling
    ├── debugger.js     # Debugger configuration section
    ├── pull.js         # Pull Odoo source code section
    ├── conf.js         # Configuration file creation section
    └── venv-only.js    # Virtual environment only setup section
```

## Extension Structure

The extension backend has also been modularized for better maintainability:

```
src/
├── extension.ts        # Main entry point (~50 lines)
├── sidebar-provider.ts # WebView provider class (~150 lines)
├── message-handlers.ts # All webview message handlers (~300 lines)
├── path-detector.ts    # Path detection utilities (~100 lines)
├── python-discovery.ts # Python version discovery (~200 lines)
├── config-parser.ts    # Configuration file parsing (~100 lines)
├── handlers.ts         # Business logic handlers (unchanged)
└── venv-manager.ts     # Virtual environment management (unchanged)
```

## Sections

### 1. Debugger Configuration (`debugger.js`)
- Configure Python path, Odoo-bin path, and configuration file
- Test configuration functionality
- Auto-complete for virtual environments and config files

### 2. Pull Odoo Source Code (`pull.js`)
- Clone Odoo source code from GitHub
- Setup virtual environment with dependencies
- Python version compatibility checking
- Directory browser integration

### 3. Create Odoo Configuration (`conf.js`)
- Create or edit Odoo configuration files
- Advanced configuration options
- Load existing configuration files
- Form validation and prefilling

### 4. Virtual Environment Only (`venv-only.js`)
- Setup only Python virtual environment
- Python version selection
- Odoo version compatibility

## Shared Components

### Utils (`utils.js`)
- Debounce utility for input handling
- Status message display
- Python compatibility checking
- Advanced fields toggle functionality

### Main (`main.js`)
- Navigation between sections
- Global message listeners
- Section initialization
- Extension communication

## Benefits of This Structure

1. **Maintainability**: Each section is in its own file, making it easier to maintain and debug
2. **Modularity**: Functions are organized by feature, reducing code duplication
3. **Scalability**: New sections can be easily added without affecting existing code
4. **Readability**: Smaller files are easier to understand and modify
5. **Separation of Concerns**: HTML, CSS, and JavaScript are properly separated