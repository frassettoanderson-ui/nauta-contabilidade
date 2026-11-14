#!/usr/bin/env bash
# Publica o site Nauta (inclui o Obrigô de obrigo.com.br) na VPS.
#   bash deploy.sh            → envia o que mudou desde o último deploy (commits + arquivos não commitados)
#   bash deploy.sh arq1 arq2  → envia só esses arquivos
# Na VPS: grava os arquivos em /var/www/nauta, commita lá, roda npm install (se package*.json mudou),
# next build e pm2 restart nauta; no fim confere se obrigo.com.br responde 200.
set -euo pipefail
cd "$(dirname "$0")"

VPS=root@80.190.76.207
KEY=/c/Users/ander/.ssh/contabo_nauta
DIR=/var/www/nauta
MARCA=.git/deploy-ultimo
SSH="ssh -i $KEY -o BatchMode=yes -o ConnectTimeout=20 $VPS"

if [ $# -gt 0 ]; then
  ARQS=("$@")
else
  ULT=$(cat "$MARCA" 2>/dev/null || echo "")
  [ -z "$ULT" ] && { echo "Sem marca de último deploy ($MARCA). Passe os arquivos: bash deploy.sh arq1 arq2"; exit 1; }
  mapfile -t ARQS < <( { git diff --name-only "$ULT" HEAD; git diff --name-only HEAD; git ls-files --others --exclude-standard; } | sort -u )
fi
[ ${#ARQS[@]} -eq 0 ] && { echo "Nada mudou desde o último deploy."; exit 0; }

ENVIAR=(); APAGAR=()
for f in "${ARQS[@]}"; do [ -f "$f" ] && ENVIAR+=("$f") || APAGAR+=("$f"); done
echo "Enviando ${#ENVIAR[@]} arquivo(s), apagando ${#APAGAR[@]}:"; printf '  %s\n' "${ENVIAR[@]}" "${APAGAR[@]}"

# 13/11/2026: mensagem do commit na VPS = DEPLOY_MSG (se informada); antes era sempre o último commit local
MSG="${DEPLOY_MSG:-$(git log -1 --format=%s)}"
[ ${#ENVIAR[@]} -gt 0 ] && tar -cf - "${ENVIAR[@]}" | $SSH "tar -xf - -C $DIR"
[ ${#APAGAR[@]} -gt 0 ] && $SSH "cd $DIR && rm -f $(printf "'%s' " "${APAGAR[@]}")"

INSTALAR=0
printf '%s\n' "${ARQS[@]}" | grep -qE '^package(-lock)?\.json$' && INSTALAR=1

$SSH "set -eo pipefail; cd $DIR
  git add -A -- $(printf "'%s' " "${ARQS[@]}")
  git diff --cached --quiet || git -c user.name=\"\$(git log -1 --format=%an)\" -c user.email=\"\$(git log -1 --format=%ae)\" commit -q -m '$(echo "$MSG" | tr -d "'")'
  git log -1 --oneline
  if [ $INSTALAR = 1 ]; then npm install --no-audit --no-fund 2>&1 | tail -2; fi
  npm run build 2>&1 | tail -3
  pm2 restart nauta --update-env >/dev/null && echo 'pm2: nauta reiniciado'
  sleep 10
  echo \"obrigo.com.br → \$(curl -s -o /dev/null -w '%{http_code}' --resolve obrigo.com.br:443:127.0.0.1 https://obrigo.com.br/sistema/obrigo/empresas)\""

[ $# -eq 0 ] && git rev-parse HEAD > "$MARCA"
echo "Deploy concluído."
