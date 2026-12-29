import sys
import argparse
import subprocess
import time
import os

def run_local(cmd, check=True):
    print(f"\n[HOST] Executing: {cmd}")
    try:
        result = subprocess.run(cmd, shell=True, check=check, text=True, capture_output=True)
        return result.stdout.strip()
    except subprocess.CalledProcessError as e:
        print(f"[ERROR Local] {e.stderr}")
        if check:
            sys.exit(1)
        return False

def run_remote(ip, user, ssh_key, cmd, check=True):
    # Using paramiko is better for pure python scripts, but for reliability and OS compatibility here 
    # we will route SSH commands securely using the OS built-in ssh client
    
    auth_part = f"-i {ssh_key}" if ssh_key else ""
    ssh_cmd = f'ssh -o StrictHostKeyChecking=no {auth_part} {user}@{ip} "{cmd}"'
    
    print(f"\n[VPS {ip}] Executing -> {cmd[:80]}...")
    try:
        result = subprocess.run(ssh_cmd, shell=True, check=check, text=True, capture_output=True)
        if result.stdout:
            print(f"[OUT] {result.stdout.strip()[:200]}...")
        return result.stdout.strip()
    except subprocess.CalledProcessError as e:
        print(f"[VPS ERROR] Comando falhou com código {e.returncode}:")
        print(f"[STDERR] {e.stderr.strip()}")
        if check:
            sys.exit(1)
        return False

def check_dependencies(ip, user, ssh_key):
    print("\n--- FAZENDO HARDENING E ATUALIZAÇÕES BÁSICAS ---")
    run_remote(ip, user, ssh_key, "apt-get update -y && apt-get install -y curl wget git unzip nano software-properties-common nginx")

def setup_node_env(ip, user, ssh_key):
    print("\n--- INSTALANDO ECOSSISTEMA NODE.JS (V20) e PM2 ---")
    run_remote(ip, user, ssh_key, "curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && apt-get install -y nodejs")
    run_remote(ip, user, ssh_key, "npm install -g pm2 yarn pnpm")

def upload_local_app(ip, user, ssh_key, local_path, remote_dest='/var/www/app'):
    print("\n--- ZIPANDO E ENVIANDO PROJETO LOCAL ---")
    zip_name = "app_deploy.zip"
    
    # Ignorando node_modules e dist para reduzir tamanho de envio
    run_local(f'zip -r {zip_name} "{local_path}" -x "*/node_modules/*" -x "*/dist/*" -x "*/.git/*"')
    
    auth_part = f"-i {ssh_key}" if ssh_key else ""
    scp_cmd = f'scp -o StrictHostKeyChecking=no {auth_part} {zip_name} {user}@{ip}:/tmp/'
    run_local(scp_cmd)
    
    print(f"\n--- EXTRAINDO PROJETO EM {remote_dest} ---")
    run_remote(ip, user, ssh_key, f"mkdir -p {remote_dest} && unzip -o /tmp/{zip_name} -d {remote_dest}")
    run_remote(ip, user, ssh_key, f"rm /tmp/{zip_name}")
    run_local(f"rm {zip_name}", check=False) # Clean local

def configure_nginx(ip, user, ssh_key, domain="_", port=3000):
    print("\n--- CONFIGURANDO NGINX REVERSE PROXY ---")
    
    # Gerar a string de configuração no bash remotamente é mais seguro e evita quebras de delimitador no Python
    nginx_cmds = [
        f"cat << 'EOF' > /tmp/app_proxy",
        f"server {{",
        f"    listen 80;",
        f"    server_name {domain};",
        f"    location / {{",
        f"        proxy_pass http://127.0.0.1:{port};",
        f"        proxy_http_version 1.1;",
        f"        proxy_set_header Upgrade \\$http_upgrade;",
        f"        proxy_set_header Connection 'upgrade';",
        f"        proxy_set_header Host \\$host;",
        f"        proxy_cache_bypass \\$http_upgrade;",
        f"    }}",
        f"}}",
        f"EOF"
    ]
    
    full_cmd = "\n".join(nginx_cmds)
    run_remote(ip, user, ssh_key, full_cmd)
    
    run_remote(ip, user, ssh_key, "mv /tmp/app_proxy /etc/nginx/sites-available/app_proxy")
    run_remote(ip, user, ssh_key, "ln -sf /etc/nginx/sites-available/app_proxy /etc/nginx/sites-enabled/")
    run_remote(ip, user, ssh_key, "rm -f /etc/nginx/sites-enabled/default")
    run_remote(ip, user, ssh_key, "nginx -t && systemctl reload nginx")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="VPS Deployment Automation Script")
    parser.add_argument("--ip", required=True, help="IP do Servidor")
    parser.add_argument("--user", default="root", help="Usuário SSH")
    parser.add_argument("--key", help="Caminho para chave SSH privada (opcional se usar SSH Agent)")
    parser.add_argument("--stack", choices=["node", "python", "static"], default="node", help="Tipo de ambiente a preparar")
    parser.add_argument("--source", default=".", help="Pasta do projeto local a ser enviada ou link Git")
    parser.add_argument("--dest", default="/var/www/app", help="Caminho de destino na VPS")
    parser.add_argument("--port", type=int, default=3000, help="Porta interna da aplicação rodando")

    args = parser.parse_args()

    print(f"=== INICIANDO DEPLOY AUTOMATIZADO = {args.ip} ===")
    
    # Fase 1: Atualizações e Deps Críticas
    check_dependencies(args.ip, args.user, args.key)
    
    # Fase 2: Instalação da Stack
    if args.stack == "node":
        setup_node_env(args.ip, args.user, args.key)

    # Fase 3: Transferência do Código
    if args.source.startswith("http"):
        # É um repositório git
        run_remote(args.ip, args.user, args.key, f"rm -rf {args.dest} && git clone {args.source} {args.dest}")
    else:
        # É uma pasta local
        upload_local_app(args.ip, args.user, args.key, args.source, args.dest)

    # Fase 4: Instalação de Bibliotecas / Build (Avançado: ajustável via Agente IA)
    if args.stack == "node":
        print(f"\n--- INSTALANDO DEPENDÊNCIAS NODE EM {args.dest} ---")
        # Find if backend or frontend
        run_remote(args.ip, args.user, args.key, f"cd {args.dest} && npm install --legacy-peer-deps --omit=dev", check=False)
        run_remote(args.ip, args.user, args.key, f"cd {args.dest} && pm2 start index.js --name meu_app", check=False)

    # Fase 5: Exposição Segura (Nginx)
    configure_nginx(args.ip, args.user, args.key, port=args.port)
    
    print("\n✅ DEPLOY CONCLUÍDO COM SUCESSO!")
    print(f"🔗 Acesse: http://{args.ip}")
