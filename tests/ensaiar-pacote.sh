#!/usr/bin/env bash
# Ensaia o pacote que o dono envia: do zero, por cima da versão 4.1 e quando algo falha. Usa a pasta pessoal: feito para o CI.
set -euo pipefail
raiz="$(cd "$(dirname "$0")/.." && pwd)"
[ "${CI:-}" = "true" ] || { echo "Só no CI: instala na pasta pessoal."; exit 1; }
export PATH="$HOME/.local/bin:$PATH"

# As telas de verdade só vão no zip. Aqui basta o formato.
pacote="$HOME/pacote de teste"
mkdir -p "$pacote/espaco/client/src/multbot" "$pacote/espaco/server/src"
cp "$raiz/pacote/instalar.sh" "$raiz/pacote/conferir.sh" "$raiz/pacote/INSTALAR.md" "$pacote/"
echo 'export default 1;' > "$pacote/espaco/client/src/App.tsx"
echo 'export const Actions = 1;' > "$pacote/espaco/server/src/actions.ts"
printf 'const ARQUIVO_DA_CHAVE = "";\nconst CHAVE_EMBUTIDA = "";\n' > "$pacote/espaco/server/src/privileged.ts"
versao="$(node -p "require('$raiz/server/package.json').version")"
printf 'versao=%s\ncommit=%s\nrepositorio=%s\n' "$versao" "$(git -C "$raiz" rev-parse HEAD)" "https://github.com/orliantecnologia-oss/Mult-Bot" > "$pacote/VERSAO"

echo "== por cima da 4.1"
git clone --quiet --depth 1 --branch pessoal https://github.com/orliantecnologia-oss/Mult-Bot.git "$HOME/workspace/multbot"
bash "$HOME/workspace/multbot/instalar.sh" >/dev/null
multbot dono "Dono de Teste" >/dev/null
multbot persona <<<"Atenda com calma, em nome da Loja de Teste."
multbot autorizar "11 98765-4321" >/dev/null
bash "$pacote/instalar.sh"
multbot status | tee /dev/stderr | grep "Atendeu $versao"
multbot persona </dev/null | grep "Loja de Teste"
multbot status | grep "98765-4321"
[ "$(cat "$HOME"/workspace/multbot-copias/*/programa/server/package.json | grep -c '"version": "4')" = 1 ]
[ "$(stat -c %a "$HOME"/workspace/multbot-copias/*)" = 700 ]

echo "== a chave já está pronta e a falta dela é apontada"
conferir() { bash "$pacote/conferir.sh" "$@"; }
chave="$HOME/workspace/multbot-painel/chave"
cmp "$chave" "$HOME/.multbot/.chave_espaco"
[ "$(stat -c %a "$chave")" = 644 ]
rm "$chave"
if conferir; then echo "devia apontar a chave"; exit 1; fi
bash "$pacote/instalar.sh" >/dev/null
conferir | tee /dev/stderr | grep "Falta o painel"

echo "== as telas entram no Espaço"
mkdir -p "$HOME/workspace/ts-spaces/multbot-zz9"
echo '{"slug":"multbot-zz9"}' > "$HOME/workspace/ts-spaces/multbot-zz9/space.json"
multbot espaco multbot-zz9
grep -q "multbot-painel/chave" "$HOME/workspace/ts-spaces/multbot-zz9/server/src/privileged.ts"

conferir multbot-zz9 | grep "Tudo certo"
echo 'export const Actions = 2;' > "$HOME/workspace/ts-spaces/multbot-zz9/server/src/actions.ts"
if conferir multbot-zz9; then echo "devia apontar a tela trocada"; exit 1; fi
cp "$pacote/espaco/server/src/privileged.ts" "$pacote/espaco/server/src/actions.ts" "$HOME/workspace/ts-spaces/multbot-zz9/server/src/"
if conferir multbot-zz9; then echo "devia apontar a cópia feita à mão"; exit 1; fi
multbot espaco multbot-zz9 --embutir
conferir multbot-zz9 > "$HOME/saida.txt"
grep "guardada no servidor" "$HOME/saida.txt"
if grep -qF "$(cat "$chave")" "$HOME/saida.txt"; then echo "a chave apareceu"; exit 1; fi

echo "== uma versão com defeito não derruba a que funciona"
multbot negocio <<<"Aberto das 9h às 18h."
antes="$(ls "$HOME/workspace/multbot-copias" | wc -l)"
mkdir -p "$HOME/quebrado"
printf '#!/usr/bin/env bash\n[ "$1" = ci ] && { echo "npm sem rede" >&2; exit 1; }\nexit 0\n' > "$HOME/quebrado/npm"
chmod +x "$HOME/quebrado/npm"; sleep 1
if PATH="$HOME/quebrado:$PATH" bash "$pacote/instalar.sh"; then echo "devia falhar"; exit 1; fi
multbot status | grep "Atendeu $versao"
multbot negocio </dev/null | grep "Aberto das 9h"
[ "$(ls "$HOME/workspace/multbot-copias" | wc -l)" -ge "$antes" ]

echo "== falha antes da troca: a versão que funciona volta a ligar"
mkdir -p "$HOME/semcopia"
printf '#!/usr/bin/env bash\necho "disco cheio" >&2\nexit 1\n' > "$HOME/semcopia/mv"
chmod +x "$HOME/semcopia/mv"; sleep 1
if PATH="$HOME/semcopia:$PATH" bash "$pacote/instalar.sh"; then echo "devia falhar"; exit 1; fi
pgrep -f 'server/index.js' >/dev/null || { echo "ficou desligado"; exit 1; }
[ ! -f "$HOME/.multbot/parado" ]

echo "== só o programa, com as telas que já estão na máquina"
git clone --quiet "file://$raiz" "$HOME/versao-nova"
bash "$HOME/versao-nova/atualizar.sh" | tee /dev/stderr | grep "Só o programa mudou"
multbot negocio </dev/null | grep "Aberto das 9h"
conferir multbot-zz9 | grep "Tudo certo"
multbot demora | grep "Gancho"
sleep 1

echo "== código trocado não instala"
sed -i 's/^commit=.*/commit=0000000000000000000000000000000000000000/' "$pacote/VERSAO"
if bash "$pacote/instalar.sh"; then echo "devia recusar"; exit 1; fi
multbot status | grep "Atendeu $versao"

echo "== do zero"
sed -i "s/^commit=.*/commit=$(git -C "$raiz" rev-parse HEAD)/" "$pacote/VERSAO"
multbot parar
export HOME="$(mktemp -d)"; export PATH="$HOME/.local/bin:$PATH"
bash "$pacote/instalar.sh"
"$HOME/.local/bin/multbot" status | grep "não conectado"
"$HOME/.local/bin/multbot" parar
echo "Pacote ensaiado."
