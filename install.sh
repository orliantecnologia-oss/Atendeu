#!/bin/bash
# Script de Instalação Automatizada - MultBot IA
# Alvo: Ubuntu 22.04+ (VPS Limpa)

set -e

# Cores para output
GREEN='\033[0;32m'
NC='\033[0m' # No Color

echo -e "${GREEN}🚀 Iniciando instalação profissional do MultBot IA...${NC}"

# 1. Update do Sistema
echo "Update do sistema..."
sudo apt update && sudo apt upgrade -y

# 2. Instalar dependências essenciais
echo "Instalando dependências essenciais (Nginx, Git, Build tools)..."
sudo apt install -y curl build-essential git nginx ufw unzip

# 3. Instalar Node.js 24 (LTS). Versões abaixo da 22.13 não rodam o sistema.
NODE_OK=$(node -e 'const [a,b]=process.versions.node.split(".").map(Number);console.log(a>22||(a===22&&b>=13)?1:0)' 2>/dev/null || echo 0)
if [ "$NODE_OK" != "1" ]; then
    echo "Instalando Node.js 24..."
    curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
    sudo apt install -y nodejs
else
    echo "Node.js já está instalado: $(node -v)"
fi

# 4. Instalar PM2 Globalmente
if ! command -v pm2 &> /dev/null; then
    echo "Instalando PM2..."
    sudo npm install -g pm2
fi

# 5. Configurar pasta do projeto (caso não esteja nela)
PROJECT_ROOT="/var/www/multbot"
if [ ! -d "$PROJECT_ROOT" ]; then
    sudo mkdir -p "$PROJECT_ROOT"
    sudo chown $USER:$USER "$PROJECT_ROOT"
fi

# 6. Dependências do backend (o frontend já vem compilado em dist/)
cd "$PROJECT_ROOT"
if [ ! -f "server/.env" ]; then
    echo "Criando arquivo server/.env inicial..."
    cp .env.example server/.env
fi
if [ -f "server/database.sqlite" ]; then
    mkdir -p backups
    echo "Salvando cópia do banco em backups/..."
    pm2 stop multbot-backend >/dev/null 2>&1 || true
    # Leva junto o -wal, onde ficam as gravações mais recentes
    tar -C server -czf "backups/banco-$(date +%Y%m%d-%H%M%S).tar.gz" $(cd server && ls database.sqlite*)
fi
echo "Instalando dependências do backend..."
(cd server && npm ci --omit=dev)

# 7. Configurar PM2 para o Backend
echo "Iniciando backend com PM2..."
# Verifica se já está rodando para reiniciar ou iniciar
if pm2 list | grep -q "multbot-backend"; then
    pm2 restart multbot-backend --update-env
else
    pm2 start server/index.js --name "multbot-backend"
fi
pm2 save
sudo env PATH="$PATH" pm2 startup systemd -u "$USER" --hp "$HOME" # Autostart no reboot

# 8. Configurar Nginx
echo "Configurando Nginx para acesso via IP..."
if grep -qs "managed by Certbot" /etc/nginx/sites-available/multbot; then
    echo "⚠️  HTTPS já configurado: mantive o Nginx atual. Compare com o nginx.conf novo e copie as mudanças."
else
    sudo cp nginx.conf /etc/nginx/sites-available/multbot
fi
sudo ln -sf /etc/nginx/sites-available/multbot /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default

# Verifica se o Nginx está ok
sudo nginx -t
sudo systemctl restart nginx

# 9. Configurar Firewall
echo "Liberando portas no Firewall (80 e SSH)..."
sudo ufw allow 'Nginx Full'
sudo ufw allow 22/tcp
sudo ufw --force enable

echo -e "${GREEN}✅ Instalação concluída com sucesso!${NC}"
echo "-------------------------------------------------------"
echo "Acesse o sistema pelo IP do seu servidor: http://$(curl -s ifconfig.me)"
echo "Crie o administrador: cd $PROJECT_ROOT/server && npm run create-admin"
echo "Ative o HTTPS: aponte um domínio para o servidor e rode o certbot (veja tutorial-vps.md)"
echo "As chaves de API podem ser configuradas pela interface do sistema."
echo "-------------------------------------------------------"
