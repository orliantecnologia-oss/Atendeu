#!/usr/bin/env bash
# Confere a instalação do MultBot e diz o que falta. Uso: bash conferir.sh [slug do Espaço]
# Não mostra chaves e não muda nada.
set -uo pipefail
pacote="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
versao="$(sed -n 's/^versao=//p' "$pacote/VERSAO" | tr -d '\r')"
multbot="$HOME/workspace/multbot/multbot"
chave="$HOME/workspace/multbot-painel/chave"
original="$HOME/.multbot/.chave_espaco"
slug="${1:-}"

bom() { echo "OK     $*"; }
falta() { echo "FALTA  $1"; echo "       Faça: $2"; exit 1; }

[ -f "$multbot" ] || falta "o programa não está instalado." "bash \"$pacote/instalar.sh\""
situacao="$(timeout 60 bash "$multbot" status 2>&1)" || falta "o programa não respondeu: $(tail -n 1 <<<"$situacao")" "bash \"$multbot\" log, corrija a causa e rode bash \"$multbot\" reiniciar"
grep -qF "MultBot $versao," <<<"$situacao" || falta "o programa no ar não é a versão $versao." "bash \"$pacote/instalar.sh\""
bom "programa $versao no ar"

[ -s "$original" ] && [ -s "$chave" ] && cmp -s "$original" "$chave" || falta "a chave do painel não foi criada ou está velha." "bash \"$pacote/instalar.sh\""
bom "chave do painel no lugar"

node -e '
  const chave = require("fs").readFileSync(process.argv[1], "utf8").trim();
  fetch("http://127.0.0.1:" + (process.env.PORT || 3701) + "/api/agente/painel", {
    method: "POST", headers: { "content-type": "application/json", "x-multbot-chave": chave }, body: JSON.stringify({ op: "estado", args: {} })
  }).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1));
' "$chave" || falta "o programa não aceitou a chave do painel." "bash \"$multbot\" reiniciar"
bom "programa aceita a chave"

[ -f "$HOME/workspace/multbot-painel/espaco/client/src/App.tsx" ] || falta "as telas não foram copiadas." "bash \"$pacote/instalar.sh\""
bom "telas prontas"

if [ -z "$slug" ]; then
  echo "Falta o painel: siga o passo 2 do INSTALAR.md e rode de novo com o slug do Espaço."
  exit 0
fi

espaco="${MULTBOT_ESPACOS:-$HOME/workspace/ts-spaces}/$slug"
[ -f "$espaco/space.json" ] || falta "não achei o Espaço \"$slug\" em $espaco." "confira o slug que a plataforma gerou"
copiar="bash \"$multbot\" espaco $slug, e publique de novo"
if ! grep -q 'const ARQUIVO_DA_CHAVE = "[^"]' "$espaco/server/src/privileged.ts" 2>/dev/null; then
  falta "as telas não foram postas no Espaço pelo comando do MultBot." "$copiar"
fi
while IFS= read -r arquivo; do
  [ "$arquivo" = "./server/src/privileged.ts" ] && continue
  cmp -s "$HOME/workspace/multbot-painel/espaco/$arquivo" "$espaco/$arquivo" || falta "o Espaço tem uma tela diferente da do pacote: $arquivo" "$copiar"
done < <(cd "$HOME/workspace/multbot-painel/espaco" && find . -type f)
bom "Espaço com as telas do pacote"
if ! grep -q 'const CHAVE_EMBUTIDA = ""' "$espaco/server/src/privileged.ts"; then
  grep -qF "$(cat "$original")" "$espaco/server/src/privileged.ts" || falta "a chave guardada no Espaço está velha." "bash \"$multbot\" espaco $slug --embutir, e publique de novo"
  bom "chave guardada no servidor do Espaço: ele precisa continuar privado"
fi
echo "Tudo certo nesta máquina. Falta só a prova do Espaço publicado: a ação multbot com {\"op\":\"estado\",\"args\":\"{}\"} precisa voltar ok: true."
