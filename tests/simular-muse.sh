#!/usr/bin/env bash
# Instala como o Muse instalaria e faz um ciclo completo com o gancho. Usa a pasta pessoal de quem roda: feito para o CI.
set -euo pipefail
sono=""; plantao=""
trap 'echo "::error::linha $LINENO: $BASH_COMMAND | ${sono//$'"'\n'"'/ / } | ${plantao:0:300}"' ERR
raiz="$(cd "$(dirname "$0")/.." && pwd)"
[ "${CI:-}" = "true" ] || { echo "Só no CI: instala na pasta pessoal."; exit 1; }

git clone --quiet "file://$raiz" "$HOME/workspace/multbot"
bash "$HOME/workspace/multbot/instalar.sh"
export PATH="$HOME/.local/bin:$PATH"
multbot status | grep "não conectado"
ss -ltn | grep 3701 | grep -v 127.0.0.1 && { echo "porta exposta"; exit 1; }
[ "$(stat -c %a "$HOME/.multbot")" = 700 ]

# Imitação do ambiente dos ganchos.
cat > "$HOME/hooks/runtime.sh" <<'FIM'
silent() { echo "SILENCIO $1"; }
wake() { echo "ACORDA $1"; }
FIM
export HATCH_HOOK_RUNTIME="$HOME/hooks/runtime.sh"
gancho="$HOME/hooks/scripts/multbot.sh"
"$gancho" | grep "^SILENCIO nada esperando"

multbot testar "Oi, quem fala?"
HATCH_HOOK_DRY_RUN=1 "$gancho" | grep "^SILENCIO would wake"
"$gancho" | grep "^ACORDA MultBot: uma conversa"
"$gancho" | grep "^SILENCIO"
conversa="$(multbot proxima)"
ref="$(sed -n 's/^CONVERSA \([^ ]*\).*/\1/p' <<<"$conversa")"
multbot responder "$ref" <<'FIM'
Oi! Aqui é o assistente virtual. "Tudo bem"? $HOME `date`
FIM
codigo=0; multbot proxima || codigo=$?
[ "$codigo" -eq 2 ]

# A máquina dorme (o programa congela) e volta: fica anotado, e o plantão atende quem esperava.
kill -STOP "$(pgrep -f 'server/index.js')"; sleep 40; kill -CONT "$(pgrep -f 'server/index.js')"; sleep 6
sono="$(multbot sono)"
grep "24 h: 1 vez" <<<"$sono"
"$gancho" >/dev/null
codigo=0; plantao="$(multbot plantao 1)" || codigo=$?
[ "$codigo" -eq 0 ] || [ "$codigo" -eq 2 ]
grep "Plantão feito" <<<"$plantao"
multbot testar "Tem alguém aí?"
ref="$(multbot plantao | sed -n 's/^CONVERSA \([^ ]*\).*/\1/p')"
multbot responder "$ref" <<<"Tem, sim." | grep Enviada

# Caiu sozinho: o gancho religa. O dono parou: não religa.
kill "$(pgrep -f 'server/index.js')"; sleep 2
"$gancho" | grep "^SILENCIO"
multbot status >/dev/null
multbot parar
"$gancho" | grep "^SILENCIO"
sleep 1; ! pgrep -f 'server/index.js'

mkdir -p "$HOME/workspace/ts-spaces/multbot-ab12"
echo '{"slug":"multbot-ab12"}' > "$HOME/workspace/ts-spaces/multbot-ab12/space.json"
# As telas vêm no pacote do produto; aqui bastam arquivos no mesmo lugar.
telas="$HOME/workspace/multbot-painel/espaco"
mkdir -p "$telas/client/src" "$telas/server/src"
echo 'export default 1;' > "$telas/client/src/App.tsx"
echo 'export const Actions = 1;' > "$telas/server/src/actions.ts"
printf 'const ARQUIVO_DA_CHAVE = "";\nconst CHAVE_EMBUTIDA = "";\n' > "$telas/server/src/privileged.ts"
multbot espaco multbot-ab12
test -f "$HOME/workspace/ts-spaces/multbot-ab12/server/src/actions.ts"
test -s "$HOME/workspace/multbot-painel/chave"

# Voz convertida pelo programa que vem na instalação, sem ffmpeg na máquina.
envios="$HOME/workspace/multbot-envios"
python3 -c "import wave,sys; w=wave.open(sys.argv[1],'wb'); w.setparams((1,2,16000,0,'NONE','')); w.writeframes(b'\\0\\1'*16000)" "$envios/fala.wav"
multbot testar "Me responde em áudio?"
ref="$(multbot proxima | sed -n 's/^CONVERSA \([^ ]*\).*/\1/p')"
multbot responder "$ref" --voz "$envios/fala.wav" <<<"Claro, falo sim." | grep Enviada
find "$HOME/.multbot/midia" -name 'envio-*.ogg' | grep -q . || { echo "voz não convertida"; exit 1; }

# Cópia de segurança: guarda, muda, volta.
dia="$(date +%F)"
multbot negocio <<<"Texto de antes."
multbot parar
mkdir -p "$HOME/.multbot/backups"
cp "$HOME/.multbot/database.sqlite" "$HOME/.multbot/backups/multbot-$dia.sqlite"
multbot negocio <<<"Texto de depois."
multbot restaurar "$dia"
multbot negocio </dev/null | grep "Texto de antes"

# Os endereços do WhatsApp respondem de verdade e geram um QR Code.
multbot conectar | grep "QR Code pronto"
file "$HOME/.multbot/qrcode.png" | grep PNG
ps -o rss= -p "$(pgrep -f 'server/index.js')" | awk '{printf "Memória: %d MB\n", $1/1024; exit ($1 > 300000)}'
multbot parar
echo "Instalação e ciclo completos."
