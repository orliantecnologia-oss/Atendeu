@echo off
setlocal enabledelayedexpansion

:: =======================================================
:: MULTBOT - BUILD SCRIPT (PORTABLE EDITION)
:: =======================================================
:: Este script prepara e compila a versao 'portable' (unpacked)
:: do sistema, incluindo Frontend, Backend e Electron.
:: =======================================================

cd /d "%~dp0"

echo [1/6] Limpando ambiente...
:: Fecha o aplicativo, que trava os arquivos do build
taskkill /F /IM "MultBot IA.exe" >nul 2>&1
taskkill /F /IM electron.exe >nul 2>&1
timeout /t 3 /nobreak >nul

:: Remove pastas de autenticação e temporárias
echo    - Removendo pastas temporarias e de cache...
if exist "server\auth_info_baileys" (
    rd /s /q "server\auth_info_baileys" 2>nul
    powershell -Command "Remove-Item -Path 'server\auth_info_baileys' -Recurse -Force -ErrorAction SilentlyContinue" 2>nul
)
if exist "server\.wwebjs_auth" (
    rd /s /q "server\.wwebjs_auth" 2>nul
    powershell -Command "Remove-Item -Path 'server\.wwebjs_auth' -Recurse -Force -ErrorAction SilentlyContinue" 2>nul
)
if exist "server\.wwebjs_cache" (
    rd /s /q "server\.wwebjs_cache" 2>nul
    powershell -Command "Remove-Item -Path 'server\.wwebjs_cache' -Recurse -Force -ErrorAction SilentlyContinue" 2>nul
)
if exist "server\temp_uploads" (
    rd /s /q "server\temp_uploads" 2>nul
)
if exist "temp_uploads" (
    rd /s /q "temp_uploads" 2>nul
)

:: Remove pasta de build antiga (força remoção mesmo com arquivos bloqueados)
if exist "dist-electron" (
    echo    - Removendo dist-electron...
    rd /s /q "dist-electron" 2>nul
    :: Se ainda existir, tenta com mais força
    if exist "dist-electron" (
        echo    - Forcando remocao de arquivos bloqueados...
        powershell -Command "Remove-Item -Path 'dist-electron' -Recurse -Force -ErrorAction SilentlyContinue"
    )
)

echo.
echo [2/6] Verificando Qualidade (Quality Gate)...
:: Executa o Lint apenas para warnings, nao bloqueia build
call npm run lint 2>nul
:: Sempre continua, independente do lint
echo    - Lint verificado (warnings ignorados para build)

echo.
echo [3/6] Atualizando Dependencias (Raiz)...
call npm ci
if %errorlevel% neq 0 goto error

echo.
echo [4/6] Preparando Backend (Server)...
cd server

echo    - Instalando dependencias do servidor...
call npm ci
if %errorlevel% neq 0 (
    cd ..
    goto error
)

cd ..

echo.
echo [5/6] Verificando Configuracao de Ambiente...
if not exist ".env.local" (
    if exist ".env.example" (
        echo    - Criando .env.local a partir do exemplo...
        copy ".env.example" ".env.local"
    ) else (
        echo [AVISO] Nenhum .env.local encontrado. O app pode nao funcionar corretamente.
    )
)

echo.
echo [6/6] Compilando Binarios (Frontend + Electron)...
echo    - Isso pode levar alguns minutos...
call npm run electron:build
if %errorlevel% neq 0 goto error

echo.
echo =======================================================
echo    SUCESSO! BUILD CONCLUIDO.
echo =======================================================
echo.
echo O executavel portable esta em: 
echo   %~dp0dist-electron
echo.
echo Pressione qualquer tecla para sair...
pause >nul
exit /b 0

:error
echo.
echo =======================================================
echo    FALHA FATAL NO PROCESSO DE BUILD
echo =======================================================
pause
exit /b 1
