#!/usr/bin/env bash
# Instala ou atualiza o Atendeu: baixa o programa do repositório, na versão exata deste pacote, e deixa as telas prontas.
# Não usa root, não abre portas e não mexe em ~/.multbot, onde ficam as conversas e a conexão.
set -euo pipefail
pacote="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

falha() { echo "ERRO: $*" >&2; exit 1; }
valor() { sed -n "s/^$1=//p" "$pacote/VERSAO" | tr -d '\r'; }

[ "$(id -u)" -ne 0 ] || falha "não rode como root."
[ -f "$pacote/VERSAO" ] && [ -f "$pacote/conferir.sh" ] && [ -f "$pacote/espaco/client/src/App.tsx" ] || falha "o pacote está incompleto. Descompacte o zip inteiro e tente de novo."
versao="$(valor versao)"; commit="$(valor commit)"; repositorio="$(valor repositorio)"
[[ "$commit" =~ ^[0-9a-f]{40}$ ]] || falha "o arquivo VERSAO está danificado."
for programa in node npm tar; do command -v "$programa" >/dev/null || falha "falta o programa $programa."; done
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=16)?0:1)' \
  || falha "este Node ($(node -v)) é antigo. O Atendeu precisa do 22.16 ou mais novo."

trabalho="$HOME/workspace"
destino="$trabalho/multbot"
novo="$trabalho/.multbot-novo"
telas="$trabalho/multbot-painel/espaco"
mkdir -p "$trabalho"
rm -rf "$novo"
parou=""
sair() {
  codigo=$?
  rm -rf "$novo"
  # Parou no meio, antes de trocar o programa: o que já funcionava volta a ligar.
  if [ -n "$parou" ] && [ -f "$destino/multbot" ]; then
    bash "$destino/multbot" iniciar >/dev/null 2>&1 || true
    echo "ERRO: a atualização parou antes de trocar o programa. A versão anterior continua no ar." >&2
  fi
  exit "$codigo"
}
trap sair EXIT

echo "Baixando o Atendeu $versao"
if ! { command -v git >/dev/null \
  && git clone --quiet --depth 1 --branch "v$versao" "$repositorio.git" "$novo" 2>/dev/null \
  && [ "$(git -C "$novo" rev-parse HEAD)" = "$commit" ]; }; then
  # Sem git, ou se a etiqueta mudou de lugar: este endereço traz o código da versão exata do pacote, e nenhum outro.
  rm -rf "$novo"; mkdir -p "$novo"
  node -e '
    fetch(process.argv[1]).then(async (r) => {
      if (!r.ok) throw new Error("resposta " + r.status);
      require("fs").writeFileSync(process.argv[2], Buffer.from(await r.arrayBuffer()));
    }).catch((e) => { console.error(e.cause?.code || e.message); process.exit(1); });
  ' "${repositorio/github.com/codeload.github.com}/tar.gz/$commit" "$novo/programa.tgz" \
    || falha "não consegui baixar. Libere github.com e codeload.github.com e rode de novo."
  tar -xzf "$novo/programa.tgz" -C "$novo" --strip-components=1
  rm -f "$novo/programa.tgz"
fi
[ -f "$novo/server/cli.js" ] && [ -f "$novo/instalar.sh" ] || falha "o programa veio incompleto. Rode de novo."

copia=""
if [ -e "$destino" ]; then
  echo "Guardando a versão anterior"
  copia="$trabalho/multbot-copias/$(date +%Y-%m-%d-%H%M%S)"
  mkdir -p "$copia"
  chmod 700 "$copia"
  # Para a versão que está no ar. Se ela já não responde, sigo: o instalador reinicia pela porta.
  parou=sim
  [ ! -f "$destino/multbot" ] || timeout 60 bash "$destino/multbot" parar >/dev/null 2>&1 || true
  # O banco também: se for preciso voltar, a versão antiga acha tudo como estava.
  if [ -f "$HOME/.multbot/database.sqlite" ]; then
    for fim in "" -wal -shm; do [ ! -f "$HOME/.multbot/database.sqlite$fim" ] || cp -p "$HOME/.multbot/database.sqlite$fim" "$copia/"; done
  fi
  mv "$destino" "$copia/programa"
  parou=""
fi
mv "$novo" "$destino"

if ! bash "$destino/instalar.sh"; then
  if [ -n "$copia" ]; then
    echo "Não deu certo. Voltando para a versão anterior." >&2
    timeout 60 bash "$destino/multbot" parar >/dev/null 2>&1 || true
    rm -rf "$destino"
    mv "$copia/programa" "$destino"
    if [ -f "$copia/database.sqlite" ]; then
      rm -f "$HOME/.multbot/database.sqlite-wal" "$HOME/.multbot/database.sqlite-shm"
      for fim in "" -wal -shm; do [ ! -f "$copia/database.sqlite$fim" ] || cp -p "$copia/database.sqlite$fim" "$HOME/.multbot/"; done
    fi
    bash "$destino/multbot" iniciar >/dev/null 2>&1 || true
  fi
  falha "a instalação parou na mensagem acima."
fi

echo "Copiando as telas"
rm -rf "$telas.nova"
mkdir -p "$(dirname "$telas")"
cp -R "$pacote/espaco" "$telas.nova"
rm -rf "$telas"
mv "$telas.nova" "$telas"

# O painel lê esta cópia da chave. Fica pronta já aqui, para o Espaço nunca abrir sem ela.
[ -s "$HOME/.multbot/.chave_espaco" ] || falha "o programa ligou, mas não criou a chave do painel. Rode de novo."
chave="$trabalho/multbot-painel/chave"
rm -f "$chave"
cp "$HOME/.multbot/.chave_espaco" "$chave"
chmod 644 "$chave"

echo "Conferindo"
bash "$pacote/conferir.sh" || falha "a instalação não ficou completa. Faça o que está escrito acima."

echo
echo "Atendeu instalado: versão $versao."
[ -z "$copia" ] || echo "A versão anterior ficou em $copia"
echo "Agora siga o INSTALAR.md do pacote, do passo 2 em diante."
