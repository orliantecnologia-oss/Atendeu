#!/usr/bin/env bash
# Gancho do MultBot: a cada poucos segundos confere se há conversa esperando e só então acorda o Muse.
# Também mantém o MultBot ligado. Não lê nem mostra o que os contatos escreveram.
set -euo pipefail
source "$HATCH_HOOK_RUNTIME"

multbot="${MULTBOT_BIN:-$HOME/.local/bin/multbot}"
ensaio=()
if [ "${HATCH_HOOK_DRY_RUN:-0}" = "1" ]; then ensaio=(--ensaio); fi

codigo=0
texto="$(timeout 50 "$multbot" gancho "${ensaio[@]}" 2>&1)" || codigo=$?

if [ "$codigo" -eq 2 ]; then
  silent "nada esperando" '{}'
elif [ "${HATCH_HOOK_DRY_RUN:-0}" = "1" ]; then
  silent "would wake" '{}'
elif [ "$codigo" -eq 0 ]; then
  wake "$texto" '{}'
else
  # Problema no próprio MultBot: avisa no máximo uma vez por hora.
  marca="$HOME/hooks/state/multbot-falha"
  mkdir -p "$(dirname "$marca")"
  if [ -n "$(find "$marca" -mmin -60 2>/dev/null)" ]; then
    silent "falha já avisada" '{}'
  else
    touch "$marca"
    wake "O MultBot está com um problema. Rode 'multbot status' e 'multbot log', tente 'multbot reiniciar' uma vez e conte ao dono em uma frase." '{}'
  fi
fi
exit 0
