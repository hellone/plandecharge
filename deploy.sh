#!/usr/bin/env bash
# Mise à jour de Plan de charge sur le serveur : récupère une branche (main par défaut) et reconstruit.
# À lancer dans /opt/plandecharge (dépôt cloné) :
#   bash deploy.sh            -> branche main
#   bash deploy.sh ma-branche -> autre branche (test)
# Première installation :
#   git clone https://github.com/hellone/plandecharge.git /opt/plandecharge && cd /opt/plandecharge && bash deploy.sh
# Tout est dans une fonction : bash lit le script en entier avant que git ne le remplace.
set -euo pipefail

deployer() {
  cd "$(dirname "$0")"
  local BRANCHE="${1:-main}"
  if [ -d .git ]; then
    git fetch origin "+refs/heads/$BRANCHE:refs/remotes/origin/$BRANCHE"
    git checkout -B "$BRANCHE" "origin/$BRANCHE"
    git reset --hard "origin/$BRANCHE"
    echo "Déploiement de la branche $BRANCHE ($(git log -1 --format='%h %s'))"
  fi

  # .env : créé au premier lancement, mot de passe généré s'il est vide
  local NOUVEAU=0
  [ -f .env ] || { cp .env.example .env; chmod 600 .env; }
  if ! grep -q '^APP_PASSWORD=.\+' .env; then
    local MDP; MDP="$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)"
    sed -i "s/^APP_PASSWORD=.*/APP_PASSWORD=${MDP}/" .env
    grep -q '^APP_PASSWORD=' .env || echo "APP_PASSWORD=${MDP}" >> .env
    NOUVEAU=1
  fi

  mkdir -p data && chown -R 1001:1001 data   # utilisateur de l image (uid 1001)
  docker compose up -d --build
  docker image prune -f >/dev/null

  # vérification
  local OK=0
  for _ in $(seq 1 20); do
    if docker exec plandecharge wget -qO- http://127.0.0.1:3000/healthz >/dev/null 2>&1; then OK=1; break; fi
    sleep 1
  done
  docker compose ps
  [ "$OK" = 1 ] || { docker compose logs --tail 40; echo "L'app ne répond pas." >&2; exit 1; }

  local DOMAINE; DOMAINE="$(grep '^PLANDECHARGE_DOMAIN=' .env | cut -d= -f2-)"
  echo "Plan de charge en ligne : https://${DOMAINE:-courtside-basket.fr}/plandecharge/"
  echo "Identifiant : $(grep '^APP_USER=' .env | cut -d= -f2-)"
  if [ "$NOUVEAU" = 1 ]; then
    echo "Mot de passe généré (à conserver, il est aussi dans .env) : $(grep '^APP_PASSWORD=' .env | cut -d= -f2-)"
  fi
}

deployer "$@"
exit
