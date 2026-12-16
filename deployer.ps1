# Envoie Plan de charge sur le VPS sans passer par GitHub
# (à lancer depuis PowerShell dans ce dossier : .\deployer.ps1)
$VPS = "root@72.62.182.58"
Set-Location $PSScriptRoot
Write-Host "1/3 Preparation de l'archive..."
tar -czf plandecharge.tar.gz index.html server.js package.json Dockerfile docker-compose.yml .env.example .dockerignore deploy.sh sauvegarde.sh README.md
Write-Host "2/3 Envoi sur le serveur (mot de passe root demande)..."
scp plandecharge.tar.gz "${VPS}:/tmp/plandecharge.tar.gz"
Write-Host "3/3 Installation et redemarrage (mot de passe root demande)..."
ssh $VPS "mkdir -p /opt/plandecharge && tar -xzf /tmp/plandecharge.tar.gz -C /opt/plandecharge && cd /opt/plandecharge && sed -i 's/\r$//' deploy.sh sauvegarde.sh && bash deploy.sh"
Remove-Item plandecharge.tar.gz
Write-Host "Termine."
