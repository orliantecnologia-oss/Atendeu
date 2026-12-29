@echo off
SETLOCAL EnableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"

echo 🚀 Iniciando empacotamento para VPS...

:: 1. Build do Frontend
echo 📦 Gerando build do frontend (Vite)...
call npm run build
if %ERRORLEVEL% neq 0 (
    echo ❌ Erro ao rodar npm run build. Verifique o projeto.
    exit /b %ERRORLEVEL%
)

:: 2. Criar pasta de deploy
if exist vps-deploy rd /s /q vps-deploy
mkdir vps-deploy

:: 3. Copiar subpastas e arquivos essenciais
echo 📂 Copiando arquivos...
mkdir vps-deploy\dist
xcopy /E /I /Y dist vps-deploy\dist

rem Certificado, banco, conversas e senhas nunca vao no pacote. /XD com caminho completo para nao excluir server\services\storage.
set "S=%~dp0server"
robocopy "%S%" vps-deploy\server /E /NFL /NDL /NJH /NJS ^
  /XD "%S%\node_modules" "%S%\certs" "%S%\storage" "%S%\logs" "%S%\temp" "%S%\temp_uploads" "%S%\public" "%S%\sessions" "%S%\auth_info_baileys" "%S%\.wwebjs_auth" "%S%\.wwebjs_cache" "%S%\test" ^
  /XF *.sqlite* *.p12 *.pem *.log .env .env.* .jwt_secret test*.js check_*.js trigger_reset.js list-http.js
if %ERRORLEVEL% geq 8 (
    echo Erro ao copiar o servidor.
    exit /b 1
)

copy install.sh vps-deploy\
copy nginx.conf vps-deploy\
copy .env.example vps-deploy\

:: 5. Comprimir usando PowerShell
echo 🤐 Compactando em multi-bot-deploy.zip...
powershell -Command "if (Test-Path multi-bot-deploy.zip) { Remove-Item multi-bot-deploy.zip }; Compress-Archive -Path vps-deploy\* -DestinationPath multi-bot-deploy.zip"

:: 6. Limpeza
rd /s /q vps-deploy

echo.
echo ✅ Tudo pronto! 
echo 📂 Arquivo gerado: multi-bot-deploy.zip
echo 🚀 Agora envie este arquivo para sua VPS na pasta /var/www/multbot
pause
