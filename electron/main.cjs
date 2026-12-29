const { app, BrowserWindow, shell } = require('electron');
const path = require('path');

function createWindow() {
    const win = new BrowserWindow({
        width: 1200,
        height: 800,
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            preload: path.join(__dirname, 'preload.js')
        },
        autoHideMenuBar: true
    });

    const isDev = !app.isPackaged;

    // Open urls in the user's browser
    win.webContents.setWindowOpenHandler(({ url }) => {
        // Only open external URLs in default browser
        if (url.startsWith('https:') || url.startsWith('http:')) {
            shell.openExternal(url);
            return { action: 'deny' };
        }
        return { action: 'allow' };
    });

    if (isDev) {
        win.loadURL('http://localhost:3000');
    } else {
        // Em produção, carrega o index.html da pasta dist
        // O path deve subir um nível (..) pois este arquivo está em electron/main.js
        win.loadFile(path.join(__dirname, '../dist/index.html'));
    }
}

let serverProcess;
let serverRestartCount = 0;
const MAX_SERVER_RESTARTS = 3;
const EXIT_FACTORY_RESET = 10; // o servidor apagou os dados e pede para subir de novo

function startServer() {
    const SERVER_PORT = 3001;
    const isDev = !app.isPackaged;
    let serverPath;

    if (isDev) {
        serverPath = path.join(__dirname, '../server/index.js');
    } else {
        // Em produção, o servidor está em app.asar.unpacked/server
        // __dirname em produção = resources/app.asar/electron
        const appPath = path.dirname(__dirname); // resources/app.asar
        const resourcesPath = path.dirname(appPath); // resources
        serverPath = path.join(resourcesPath, 'app.asar.unpacked/server/index.js');
    }

    console.log('Iniciando servidor backend em:', serverPath);

    // Usar fork para rodar em processo separado e não bloquear a thread principal
    const { fork } = require('child_process');
    const fs = require('fs');
    const { dialog } = require('electron');

    try {
        const userDataPath = app.getPath('userData');
        console.log('UserData Path:', userDataPath);

        // --- LOGGING ---
        const logPath = path.join(userDataPath, 'app_debug.log');
        const logToFile = (msg) => {
            try {
                fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${msg}\n`);
            } catch (e) {
                // Silently fail - don't crash for logging
            }
        };

        logToFile(`Iniciando app... UserData: ${userDataPath}`);
        logToFile(`Server Path alvo: ${serverPath}`);

        // --- CLEANUP: Truncar error_startup.txt se muito grande ---
        const errorLogPath = path.join(userDataPath, 'error_startup.txt');
        try {
            if (fs.existsSync(errorLogPath)) {
                const stats = fs.statSync(errorLogPath);
                if (stats.size > 1 * 1024 * 1024) { // > 1MB
                    logToFile(`Truncando error_startup.txt (${(stats.size / 1024 / 1024).toFixed(1)}MB)`);
                    fs.writeFileSync(errorLogPath, `[${new Date().toISOString()}] Log truncado pelo Electron\n`);
                }
            }
        } catch { /* ignore */ }

        if (!fs.existsSync(serverPath)) {
            const msg = `CRITICAL: Arquivo do servidor não encontrado em: ${serverPath}`;
            logToFile(msg);
            dialog.showErrorBox('Erro Fatal', `O arquivo do servidor não foi encontrado.\n${serverPath}`);
            return;
        }

        // Verify node_modules presence
        const serverDir = path.dirname(serverPath);
        const nodeModulesPath = path.join(serverDir, 'node_modules');
        if (!fs.existsSync(nodeModulesPath)) {
            logToFile(`WARNING: node_modules not found in ${serverDir}. This will likely cause a crash.`);
        } else {
            logToFile(`node_modules found in ${serverDir}`);
        }

        try {
            // Usar 'pipe' para capturar saida
            serverProcess = fork(serverPath, [], {
                cwd: serverDir, // CRITICAL: Set CWD to server directory so requires work
                stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
                env: {
                    ...process.env,
                    PORT: SERVER_PORT,
                    NODE_ENV: isDev ? 'development' : 'production',
                    USER_DATA_PATH: userDataPath,
                    MULTBOT_DESKTOP: '1'
                }
            });

            serverProcess.stdout.on('data', (data) => logToFile(`SERVER OUT: ${data}`));
            serverProcess.stderr.on('data', (data) => logToFile(`SERVER ERR: ${data}`));

            serverProcess.on('message', (msg) => {
                logToFile(`SERVER MSG: ${JSON.stringify(msg)}`);
            });

            serverProcess.on('error', (err) => {
                const msg = `SERVER SPAWN ERROR: ${err.message}`;
                logToFile(msg);
                dialog.showErrorBox(
                    'Erro no Servidor',
                    `Falha ao iniciar o processo do servidor backend:\n${err.message}`
                );
            });

            serverProcess.on('exit', (code, signal) => {
                const msg = `SERVER DIED! Code: ${code}, Signal: ${signal}`;
                logToFile(msg);

                if (code === EXIT_FACTORY_RESET) return startServer();

                // Auto-restart se o servidor morreu inesperadamente
                if (code !== 0 && code !== null) {
                    serverRestartCount++;
                    if (serverRestartCount <= MAX_SERVER_RESTARTS) {
                        const delay = serverRestartCount * 2000; // 2s, 4s, 6s
                        logToFile(`Auto-restart ${serverRestartCount}/${MAX_SERVER_RESTARTS} em ${delay}ms...`);
                        setTimeout(() => startServer(), delay);
                    } else {
                        logToFile(`Máximo de tentativas de restart atingido (${MAX_SERVER_RESTARTS}).`);
                        dialog.showErrorBox(
                            'Servidor Parou',
                            `O servidor backend parou após ${MAX_SERVER_RESTARTS} tentativas.\nCódigo: ${code}\nConsulte o log em: ${logPath}`
                        );
                    }
                }
            });

            logToFile(`Servidor iniciado (PID: ${serverProcess.pid})`);
        } catch (error) {
            logToFile(`MAIN THREAD ERROR: ${error}`);
            dialog.showErrorBox('Erro Fatal', `Exceção ao tentar iniciar o servidor:\n${error.message}`);
        }
    } catch (err) { // Catch for the outer try block, handling general startup errors
        console.error('Erro fatal na inicialização do servidor:', err);
        try {
            dialog.showErrorBox('Erro Crítico', `Falha grave na inicialização do servidor:\n${err.message}`);
        } catch (e) {
            // Silently fail if dialog itself fails
        }
    }
}

// Duas cópias abertas disputariam a mesma conexão do WhatsApp e o mesmo banco.
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
});

app.whenReady().then(() => {
    startServer();
    createWindow();
    if (!app.isPackaged) {
        console.log('Modo Dev: AutoUpdater desabilitado');
    }

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

app.on('will-quit', () => {
    if (serverProcess) {
        serverProcess.kill();
        serverProcess = null;
    }
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});
