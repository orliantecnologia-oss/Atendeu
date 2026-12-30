#!/usr/bin/env bash
# Instala ou atualiza o programa do Atendeu. Não usa root, não abre portas e não altera nada fora da pasta do usuário.
set -euo pipefail
cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"

falha() { echo "ERRO: $*" >&2; exit 1; }

command -v node >/dev/null || falha "falta o Node.js 22.16 ou mais novo."
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=16)?0:1)' \
  || falha "este Node ($(node -v)) é antigo. O Atendeu precisa do 22.16 ou mais novo."

# Atrás de um proxy que inspeciona a conexão, o Node só confia nos certificados do sistema se for avisado.
if [ -z "${NODE_EXTRA_CA_CERTS:-}" ] && [ -f /etc/ssl/certs/ca-certificates.crt ]; then
  export NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt
fi

echo "1/4 Dependências"
# Nenhuma precisa compilar nem rodar script de instalação.
npm ci --omit=dev --ignore-scripts --no-audit --no-fund --prefix server

echo "2/4 Comando multbot"
chmod +x multbot instalar.sh muse/gancho.sh
mkdir -p "$HOME/.local/bin"
ln -sfn "$PWD/multbot" "$HOME/.local/bin/multbot"

echo "3/4 Gancho do Muse"
mkdir -p "$HOME/hooks/scripts" "$HOME/hooks/state"
cp muse/gancho.sh "$HOME/hooks/scripts/multbot.sh"
chmod +x "$HOME/hooks/scripts/multbot.sh"

echo "4/4 Iniciando"
./multbot reiniciar

cat <<'FIM'

Programa instalado. Faltam os passos que só o Muse faz: o Espaço e o gancho (AGENTS.md, passos 2 a 4).
Se "multbot" não for encontrado, use ~/.local/bin/multbot.
FIM
