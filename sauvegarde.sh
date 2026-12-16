#!/usr/bin/env bash
# Sauvegarde de la base Plan de charge (à lancer chaque nuit par cron).
# Copie cohérente même pendant que l'app tourne (VACUUM INTO), compressée, gardée 14 jours.
# Installation : crontab -e  puis ajouter :
#   40 3 * * * /opt/plandecharge/sauvegarde.sh >> /var/log/plandecharge-sauvegarde.log 2>&1
set -euo pipefail

DOSSIER=/root/sauvegardes
GARDER_JOURS=14
NOM="plandecharge-$(date +%F-%H%M).db"

mkdir -p "$DOSSIER"
cd "$(dirname "$0")"
docker exec plandecharge node --disable-warning=ExperimentalWarning -e "const {DatabaseSync}=require('node:sqlite');new DatabaseSync('/data/plandecharge.db').exec(\"VACUUM INTO '/data/$NOM'\")"
mv "data/$NOM" "$DOSSIER/$NOM"
gzip -f "$DOSSIER/$NOM"
find "$DOSSIER" -name 'plandecharge-*.db.gz' -mtime +"$GARDER_JOURS" -delete
echo "$(date '+%F %T') sauvegarde OK : $DOSSIER/$NOM.gz ($(du -h "$DOSSIER/$NOM.gz" | cut -f1))"
