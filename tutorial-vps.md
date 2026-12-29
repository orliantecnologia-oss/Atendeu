# 📖 Tutorial: Deploy MultBot em VPS Dedicada (Ubuntu 22.04)

Este guia ajudará você a configurar o **MultBot** na sua VPS Hostinger de forma profissional e automática.

---

## 📦 Passo 1: Preparar o Pacote (No Windows)

Não é necessário enviar arquivo por arquivo. Use o script de automação que criei:

1. Na pasta raiz do projeto no seu computador, localize o arquivo `build-vps.bat`.
2. Dê um clique duplo para executá-lo.
3. O script irá:
   - Gerar o build do frontend automaticamente.
   - Organizar as pastas `server` e `dist`.
   - Criar um arquivo chamado `multi-bot-deploy.zip`.

---

## 🚀 Passo 2: Enviar para a VPS

1. Use um cliente SFTP (como **FileZilla** ou **WinSCP**) para conectar na sua VPS.
2. Crie a pasta `/var/www/multbot` se ela não existir.
3. Envie o arquivo `multi-bot-deploy.zip` para dentro dessa pasta.

---

## 🛠️ Passo 3: Instalação Automatizada (No Terminal da VPS)

Conecte-se à sua VPS via SSH e execute os seguintes comandos:

```bash
# Entre na pasta
cd /var/www/multbot

# Descompacte o arquivo (instale o unzip se necessário: sudo apt install unzip)
sudo apt install unzip -y
unzip multi-bot-deploy.zip

# Dê permissão de execução ao instalador
chmod +x install.sh

# Inicie a instalação (isso configurará Node.js, PM2, Nginx e Firewall)
./install.sh
```

---

## 🌐 Passo 4: Acesso e Configuração

1. Após o script terminar, o sistema estará online no **IP da sua VPS**.
2. Acesse pelo navegador: `http://SEU_IP_DA_VPS`
3. Entre no Dashboard e vá em **Configurações** para inserir suas chaves de API:
   - **OpenRouter Key**
4. Leia o QR Code do WhatsApp na aba de conexão.

---

## 🔐 Passo 5: Administrador e HTTPS

Crie a conta de administrador:

```bash
cd /var/www/multbot/server
npm run create-admin
pm2 restart multbot-backend
```

Sem HTTPS, senhas trafegam abertas e o navegador bloqueia a gravação de áudio. Aponte um domínio para o IP da VPS,
troque `server_name _;` por esse domínio em `/etc/nginx/sites-available/multbot` e rode:

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d SEU_DOMINIO
```

O certificado `.p12` da Efí não vai mais no pacote: envie pelo painel do administrador.

## ♻️ Atualizar uma instalação

Envie o novo `multi-bot-deploy.zip`, rode `unzip -o multi-bot-deploy.zip` e `./install.sh`. O banco é copiado para
`backups/` antes, e o esquema é atualizado sozinho. Todos precisam entrar de novo no painel.

---

## 🛡️ Comandos Úteis na VPS

- **Ver se o sistema está rodando:** `pm2 status`
- **Ver erros do sistema:** `pm2 logs multbot-backend`
- **Reiniciar o sistema:** `pm2 restart multbot-backend`
- **Ver logs do Nginx (Acesso Web):** `sudo tail -f /var/log/nginx/error.log`

---

> [!TIP]
> **Segurança:** O script já configura o Firewall (UFW) para permitir apenas as portas necessárias (80 e 22).
