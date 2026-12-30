#!/usr/bin/env bash
# Atualiza só o programa, com as telas que já estão nesta máquina. Usa o instalador do pacote: guarda a versão
# anterior e volta para ela se algo falhar.
set -euo pipefail
raiz="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)"
falha() { echo "ERRO: $*" >&2; exit 1; }

telas="$HOME/workspace/multbot-painel/espaco"
[ -f "$telas/client/src/App.tsx" ] || falha "não achei as telas em $telas. Use o pacote zip."
[ "$raiz" != "$(readlink -f "$HOME/workspace/multbot")" ] || falha "rode a partir de uma cópia nova, fora de ~/workspace/multbot."

pacote="$(mktemp -d)"
trap 'rm -rf "$pacote"' EXIT
cp "$raiz/pacote/instalar.sh" "$raiz/pacote/conferir.sh" "$raiz/pacote/INSTALAR.md" "$pacote/"
cp -R "$telas" "$pacote/espaco"
printf 'versao=%s\ncommit=%s\nrepositorio=%s\n' "$(node -p 'require(process.argv[1]).version' "$raiz/server/package.json")" \
  "$(git -C "$raiz" rev-parse HEAD)" "https://github.com/orliantecnologia-oss/Mult-Bot" > "$pacote/VERSAO"
bash "$pacote/instalar.sh" | sed '/INSTALAR.md do pacote/d'
echo "Só o programa mudou: o Espaço não precisa ser publicado de novo."
