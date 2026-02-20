const { app, BrowserWindow, ipcMain } = require('electron');
const pty = require('node-pty');
const os = require('os');
const path = require('path');

let windows = {};
let terminals = {};
let windowIdCounter = 0;

function findShell() {
    const gitBashPaths = [
        'C:\\Program Files\\Git\\bin\\bash.exe',
        'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
    ];
    
    const fs = require('fs');
    for (const p of gitBashPaths) {
        if (fs.existsSync(p)) {
            return p;
        }
    }
    
    return 'cmd.exe';
}

function createWindow() {
    const id = ++windowIdCounter;
    
    const win = new BrowserWindow({
        width: 1200,
        height: 800,
        minWidth: 600,
        minHeight: 400,
        title: 'MultiTerminal',
        backgroundColor: '#1e1e1e',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false
        }
    });
    
    win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
    
    win.on('closed', () => {
        for (const termId in terminals) {
            if (terminals[termId].windowId === id) {
                try {
                    terminals[termId].process.kill();
                } catch (e) {}
                delete terminals[termId];
            }
        }
        delete windows[id];
    });
    
    windows[id] = win;
    
    console.log(`[Main] Created window ${id}`);
    
    return { win, id };
}

ipcMain.handle('terminal:create', async (event, { cwd, shell }) => {
    const windowId = event.sender.id;
    const shellPath = shell || findShell();
    const workingDir = cwd || os.homedir();
    
    console.log(`[Main] Creating terminal in ${workingDir} with shell ${shellPath}`);
    
    try {
        const ptyProcess = pty.spawn(shellPath, ['--login'], {
            name: 'xterm-256color',
            cols: 80,
            rows: 30,
            cwd: workingDir,
            env: {
                ...process.env,
                TERM: 'xterm-256color'
            }
        });
        
        const termId = `term-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
        
        terminals[termId] = {
            process: ptyProcess,
            windowId: windowId
        };
        
        ptyProcess.onData((data) => {
            if (windows[windowId] && !windows[windowId].isDestroyed()) {
                windows[windowId].webContents.send('terminal:data', { termId, data });
            }
        });
        
        ptyProcess.onExit(({ exitCode }) => {
            console.log(`[Main] Terminal ${termId} exited with code ${exitCode}`);
            if (windows[windowId] && !windows[windowId].isDestroyed()) {
                windows[windowId].webContents.send('terminal:exit', { termId, exitCode });
            }
            delete terminals[termId];
        });
        
        console.log(`[Main] Created terminal ${termId} with PID ${ptyProcess.pid}`);
        
        return { termId, shell: shellPath, pid: ptyProcess.pid };
    } catch (error) {
        console.error(`[Main] Failed to create terminal: ${error.message}`);
        throw error;
    }
});

ipcMain.on('terminal:write', (event, { termId, data }) => {
    if (terminals[termId]) {
        terminals[termId].process.write(data);
    }
});

ipcMain.on('terminal:resize', (event, { termId, cols, rows }) => {
    if (terminals[termId]) {
        terminals[termId].process.resize(cols, rows);
    }
});

ipcMain.on('terminal:kill', (event, { termId }) => {
    if (terminals[termId]) {
        try {
            terminals[termId].process.kill();
        } catch (e) {}
        delete terminals[termId];
    }
});

ipcMain.handle('shell:get', async () => {
    return findShell();
});

app.whenReady().then(() => {
    console.log('[Main] App ready, creating window');
    createWindow();
});

app.on('window-all-closed', () => {
    console.log('[Main] All windows closed, quitting');
    for (const termId in terminals) {
        try {
            terminals[termId].process.kill();
        } catch (e) {}
    }
    app.quit();
});

app.on('activate', () => {
    if (Object.keys(windows).length === 0) {
        createWindow();
    }
});
