# Plan de charge

Application web simple pour savoir si l'équipe tient la charge, mois par mois.

1. **Équipe** : la capacité annuelle de chaque équipier, en jours, lissée sur 12 mois.
2. **Applications** : la charge annuelle de chaque application, lissée sur 12 mois.
3. **Affectations** : une grille avec les applications en lignes et les équipiers en colonnes, pour cocher qui travaille sur quoi. Elle propose une recherche, des filtres et un bouton « Toutes » par équipier.
4. **Synthèse** : pour chaque mois, la charge couverte, la surcharge (charge qu'aucun équipier rattaché ne peut couvrir) et la sous-charge (jours libres).

Quand on modifie un mois à la main, l'écart à replacer s'affiche. Le bouton « Répartir » le ventile sur les mois qui n'ont pas été modifiés, et le bouton « Relisser » remet l'année à parts égales.

## Architecture

- `index.html` : toute l'interface, sans étape de build.
- `server.js` : un serveur Node sans dépendance npm (Node 22.13 ou plus, SQLite intégré). Il sert la page, une petite API JSON et `/healthz`.
- Les données sont dans une base SQLite partagée (`data/plandecharge.db`) : tout le monde voit et modifie les mêmes données. Les modifications des autres apparaissent sous 15 secondes. Si deux personnes modifient la même ligne en même temps, c'est la dernière modification qui l'emporte.
- L'accès est protégé par un identifiant et un mot de passe communs (authentification HTTP Basic), définis dans `.env`.

## Déploiement sur le VPS (même méthode que Courtside)

L'app tourne dans Docker sur le VPS, dans `/opt/plandecharge`. Elle passe derrière le Traefik de n8n (réseau `n8n_default`, HTTPS automatique) et répond sur **https://courtside-basket.fr/plandecharge/**. Le routeur Traefik ne prend que le chemin `/plandecharge` du domaine, et il a une priorité plus haute que celui de Courtside. Le reste du domaine continue donc d'aller à Courtside.

### Première installation, via GitHub

Après avoir poussé ce dossier sur `github.com/hellone/plandecharge`, lancer sur le VPS :

```bash
git clone https://github.com/hellone/plandecharge.git /opt/plandecharge
cd /opt/plandecharge && bash deploy.sh
```

Le script crée `.env`, génère le mot de passe (il l'affiche une seule fois), construit l'image, démarre le conteneur et vérifie que l'app répond.

### Mises à jour

```bash
cd /opt/plandecharge && bash deploy.sh            # branche main
cd /opt/plandecharge && bash deploy.sh ma-branche # autre branche
```

### Sans GitHub, depuis le PC

Dans PowerShell, depuis `C:\dev\plan-de-charge` :

```powershell
.\deployer.ps1
```

Le script envoie les fichiers sur le VPS par `scp`, puis lance `deploy.sh`. Le mot de passe root est demandé deux fois.

### Sauvegardes

`sauvegarde.sh` fait une copie cohérente de la base (`VACUUM INTO`) dans `/root/sauvegardes`, et garde les 14 derniers jours. Pour la lancer chaque nuit, faire `crontab -e`, puis ajouter :

```
40 3 * * * /opt/plandecharge/sauvegarde.sh >> /var/log/plandecharge-sauvegarde.log 2>&1
```

Pour restaurer une sauvegarde :

```bash
cd /opt/plandecharge && docker compose stop
gunzip -c /root/sauvegardes/plandecharge-AAAA-MM-JJ-HHMM.db.gz > data/plandecharge.db
rm -f data/plandecharge.db-wal data/plandecharge.db-shm
chown 1001:1001 data/plandecharge.db && docker compose up -d
```

### Changer le mot de passe

Modifier `APP_PASSWORD` dans `/opt/plandecharge/.env`, puis lancer `docker compose up -d`.

## Lancer en local, sans Docker

```bash
npm run dev        # sans mot de passe, sur http://localhost:3000
```

On peut aussi ouvrir `index.html` directement dans un navigateur. Les données restent alors dans le navigateur (`localStorage`).
