# ==============================================================================
# EduNova Pro - Installeur 1-Clic sur PC Client depuis Kit USB (100% Hors-Ligne)
# ==============================================================================
# A executer sur le PC SERVEUR du Client dans PowerShell (Administrateur) :
#   powershell -ExecutionPolicy Bypass -File "E:\Kit-EduNova-Client\INSTALLER-SUR-PC-CLIENT.ps1"
# ==============================================================================

param(
  [string]$InstallDir = "C:\EduNova-Pro-Official",
  [ValidateSet("lan", "standalone", "")]
  [string]$Mode = "",
  [string]$LanIp = "",
  [string]$Hostname = "",
  [string]$Label = "",
  [switch]$SkipDailyBackupTask
)

$ErrorActionPreference = "Stop"

# Repertoire racine du Kit USB (la ou se trouve ce script)
$KitRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Test-Path (Join-Path $KitRoot "EduNova-Pro-Official"))) {
  # Si lance depuis deploy\local-lan directement
  $KitRoot = (Get-Location).Path
}

Write-Host ""
Write-Host "========================================================================" -ForegroundColor Cyan
Write-Host "  EduNova Pro - Installation Client depuis Kit USB (100% Hors-Ligne)" -ForegroundColor Cyan
Write-Host "========================================================================" -ForegroundColor Cyan

# 1. Verifier les droits Administrateur
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
  Write-Host "[ERREUR] Veuillez ouvrir PowerShell en tant qu'ADMINISTRATEUR puis relancer ce script." -ForegroundColor Red
  exit 1
}

# 2. Copier l'application vers C:\EduNova-Pro-Official (sans ecraser un .env.local existant)
$kitAppDir = Join-Path $KitRoot "EduNova-Pro-Official"
if (-not (Test-Path (Join-Path $kitAppDir "docker-compose.local.yml"))) {
  Write-Host "[ERREUR] Dossier 'EduNova-Pro-Official' introuvable dans $KitRoot." -ForegroundColor Red
  exit 1
}

Write-Host "[1/8] Copie d'EduNova Pro vers $InstallDir..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
$prevErr = $ErrorActionPreference
$ErrorActionPreference = "Continue"
robocopy $kitAppDir $InstallDir /E /R:1 /W:1 /NFL /NDL /NJH /NJS /XF ".env.local" | Out-Null
$rc = $LASTEXITCODE
$ErrorActionPreference = $prevErr
if ($rc -gt 7) {
  Write-Host "[ERREUR] Echec de la copie vers $InstallDir (robocopy code $rc)." -ForegroundColor Red
  exit 1
}
Set-Location $InstallDir
Write-Host "      Fichiers installes dans $InstallDir." -ForegroundColor Green

# 3. Verifier Docker Desktop (si absent, preparer Windows + guider l'utilisateur)
Write-Host "[2/8] Verification de Docker Desktop..." -ForegroundColor Yellow
$ErrorActionPreference = "Continue"
docker info 2>&1 | Out-Null
$dockerReady = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevErr

if (-not $dockerReady) {
  Write-Host "[ACTION REQUISE] Docker Desktop n'est pas encore installe ou demarre sur ce PC." -ForegroundColor Yellow
  $runPrep = Read-Host "Voulez-vous activer WSL2 / Virtualisation Windows maintenant ? (O/N, defaut = O)"
  if ($runPrep.Trim().ToUpper() -ne "N") {
    & powershell -ExecutionPolicy Bypass -File ".\deploy\local-lan\prepare-windows-docker.ps1"
  }
  $kitInstallers = Join-Path $KitRoot "installers"
  Write-Host ""
  Write-Host "Etapes suivantes :" -ForegroundColor Cyan
  Write-Host "  1. Redemarrez ce PC Windows." -ForegroundColor White
  Write-Host "  2. Installez Docker Desktop depuis : $kitInstallers" -ForegroundColor White
  Write-Host "  3. Ouvrez Docker Desktop jusqu'a voir 'Engine running' (vert)." -ForegroundColor White
  Write-Host "  4. Relancez simplement ce meme script !" -ForegroundColor White
  exit 0
}
Write-Host "      Docker Engine pret." -ForegroundColor Green

# 4. Charger les images Docker depuis la cle USB (100% Hors-Ligne)
$tarPath = Join-Path $KitRoot "docker-images\edunova-images.tar"
Write-Host "[3/8] Chargement des images Docker hors-ligne..." -ForegroundColor Yellow
if (Test-Path $tarPath) {
  Write-Host "      Chargement de $tarPath (patientez 1 a 3 minutes)..." -ForegroundColor Gray
  $ErrorActionPreference = "Continue"
  docker load -i $tarPath
  $loadExit = $LASTEXITCODE
  $ErrorActionPreference = $prevErr
  if ($loadExit -ne 0) {
    Write-Host "[ERREUR] Echec de docker load (code $loadExit)." -ForegroundColor Red
    exit 1
  }
  Write-Host "      Toutes les images Docker sont chargees localement." -ForegroundColor Green
} else {
  Write-Host "      [Note] Archive edunova-images.tar absente : Docker telechargera les images via Internet." -ForegroundColor Yellow
}

# 5. Collecter les parametres du Client (Mode, IP, Nom reseau, Label)
$detectedIps = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object {
    $_.IPAddress -match '^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[0-1])\.)' -and
    $_.InterfaceAlias -notmatch 'WSL|Hyper-V|vEthernet|Docker|Loopback'
  } |
  Select-Object -ExpandProperty IPAddress -Unique
$defaultLanIp = if ($detectedIps) { ($detectedIps | Select-Object -First 1) } else { "localhost" }

if (-not $Mode) {
  Write-Host ""
  Write-Host "Type d'installation pour ce Client :" -ForegroundColor White
  Write-Host "  [1] Serveur Local Multi-PC (LAN - accessible sur tout le reseau de l'ecole)" -ForegroundColor Cyan
  Write-Host "  [2] Poste Autonome (1 seul PC sur http://localhost:3000)" -ForegroundColor Cyan
  $choice = Read-Host "Votre choix (1 ou 2, defaut = 1)"
  $Mode = if ($choice.Trim() -eq "2") { "standalone" } else { "lan" }
}

if ($Mode -eq "lan" -and -not $LanIp) {
  Write-Host "IP LAN detectee sur ce PC : $defaultLanIp" -ForegroundColor Gray
  $typedIp = Read-Host "IP fixe du serveur (Entree pour garder $defaultLanIp)"
  $LanIp = if ($typedIp.Trim()) { $typedIp.Trim() } else { $defaultLanIp }
} elseif (-not $LanIp) {
  $LanIp = "localhost"
}

if ($Mode -eq "lan" -and -not $Hostname) {
  $typedHost = Read-Host "Nom reseau local (.local) (Entree pour 'edunova-server')"
  $Hostname = if ($typedHost.Trim()) { $typedHost.Trim() } else { "edunova-server" }
}

if (-not $Label) {
  $defaultLabel = "Serveur Local EduNova Pro"
  $typedLabel = Read-Host "Nom de l'etablissement affiche dans l'app (Entree = $defaultLabel)"
  $Label = if ($typedLabel.Trim()) { $typedLabel.Trim() } else { $defaultLabel }
}

# 6. Generer un .env.local neuf et unique pour CE client
Write-Host "[4/8] Generation des secrets locaux uniques (.env.local)..." -ForegroundColor Yellow
if (-not (Test-Path ".env.local")) {
  $nodeArgs = @("deploy/local-lan/setup-local-env.mjs", "--mode=$Mode", "--ip=$LanIp", "--label=$Label")
  if ($Hostname) { $nodeArgs += "--hostname=$Hostname" }

  $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
  if ($nodeCmd) {
    & node @nodeArgs
  } else {
    $workDir = (Get-Location).Path
    docker run --rm -v "${workDir}:/work" -w /work node:22-alpine node @nodeArgs
  }
  if ($LASTEXITCODE -ne 0) {
    throw "Echec de generation de .env.local."
  }
  Write-Host "      .env.local genere avec des cles uniques pour ce client." -ForegroundColor Green
} else {
  Write-Host "      .env.local deja present : conserve." -ForegroundColor Green
}

# 7. Pare-feu Windows & Alimentation serveur
Write-Host "[5/8] Configuration Pare-feu Windows (TCP 3000 + mDNS UDP 5353) & alimentation..." -ForegroundColor Yellow
if ($Mode -eq "lan") {
  if (-not (Get-NetFirewallRule -DisplayName "EduNova Pro LAN (Port 3000)" -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName "EduNova Pro LAN (Port 3000)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private,Domain | Out-Null
  }
  if (-not (Get-NetFirewallRule -DisplayName "EduNova Pro mDNS (.local)" -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName "EduNova Pro mDNS (.local)" -Direction Inbound -Protocol UDP -LocalPort 5353 -Action Allow -Profile Private,Domain | Out-Null
  }
  powercfg /change standby-timeout-ac 0 | Out-Null
  Write-Host "      Pare-feu ouvert (profil Prive) et mise en veille secteur desactivee." -ForegroundColor Green
} else {
  Write-Host "      Mode Poste Autonome (127.0.0.1:3000)." -ForegroundColor Green
}

# 8. Demarrer les 6 conteneurs (sans recompiler si l'image est deja chargee)
Write-Host "[6/8] Demarrage des 6 conteneurs EduNova Pro + Supabase Local..." -ForegroundColor Yellow
$ErrorActionPreference = "Continue"
docker compose -f docker-compose.local.yml --env-file .env.local up -d --wait edunova-db
$dbUpExit = $LASTEXITCODE
$ErrorActionPreference = $prevErr
if ($dbUpExit -ne 0) {
  Write-Host "[ERREUR] Impossible de demarrer edunova-db." -ForegroundColor Red
  exit 1
}

# Synchroniser les mots de passe des roles internes Supabase
$pgPassLine = Get-Content ".env.local" | Where-Object { $_ -match '^POSTGRES_PASSWORD=' } | Select-Object -First 1
if ($pgPassLine) {
  $pgPass = $pgPassLine.Substring("POSTGRES_PASSWORD=".Length).Trim()
  $escapedPass = $pgPass.Replace("'", "''")
  $syncSql = "SELECT format('ALTER ROLE %I WITH PASSWORD ''$escapedPass'';', rolname) FROM pg_roles WHERE rolname IN ('postgres','supabase_admin','supabase_auth_admin','authenticator','supabase_storage_admin','pgbouncer') \gexec"
  $ErrorActionPreference = "Continue"
  $syncSql | docker exec -i edunova-db psql -v ON_ERROR_STOP=1 -U supabase_admin -d postgres 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) {
    $syncSql | docker exec -i edunova-db psql -v ON_ERROR_STOP=1 -U postgres -d postgres 2>$null | Out-Null
  }
  $ErrorActionPreference = $prevErr
}

# Verifier si l'image edunova-app est deja presente localement (chargee depuis le tar USB)
$ErrorActionPreference = "Continue"
docker image inspect "edunova-local-edunova-app:latest" 2>&1 | Out-Null
$hasLocalAppImage = ($LASTEXITCODE -eq 0)
if ($hasLocalAppImage) {
  docker compose -f docker-compose.local.yml --env-file .env.local up -d --no-build
} else {
  docker compose -f docker-compose.local.yml --env-file .env.local up -d --build
}
$upExit = $LASTEXITCODE
$ErrorActionPreference = $prevErr
if ($upExit -ne 0) {
  Write-Host "[ERREUR] Echec du demarrage de la stack Docker (code $upExit)." -ForegroundColor Red
  exit 1
}

# Attendre que edunova-auth soit healthy (garantit que les migrations auth.* sont terminees avant l'import)
Write-Host "      Attente initialisation GoTrue Auth (migrations internes)..." -ForegroundColor Gray
for ($i = 1; $i -le 30; $i++) {
  $ErrorActionPreference = "Continue"
  $authHealth = ((docker inspect -f "{{.State.Health.Status}}" edunova-auth 2>$null) | Out-String).Trim()
  $ErrorActionPreference = $prevErr
  if ($authHealth -eq "healthy") { break }
  Start-Sleep -Seconds 2
}
Write-Host "      Les 6 conteneurs sont actifs." -ForegroundColor Green

# 9. Importer automatiquement la base de donnees depuis database\ du Kit USB
Write-Host "[7/8] Importation de la base de donnees depuis le Kit USB..." -ForegroundColor Yellow
$kitDbDir = Join-Path $KitRoot "database"
$publicSql = Get-ChildItem -Path $kitDbDir -Filter "edunova_public_full_*.sql" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$authSql   = Get-ChildItem -Path $kitDbDir -Filter "edunova_auth_full_*.sql" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$schemaSql = Get-ChildItem -Path $kitDbDir -Filter "edunova_schema_vierge_*.sql" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
$genericSql = Get-ChildItem -Path $kitDbDir -Filter "*.sql" -ErrorAction SilentlyContinue | Where-Object { $_.Name -notlike "edunova_auth_*" } | Sort-Object LastWriteTime -Descending | Select-Object -First 1

$ErrorActionPreference = "Continue"
docker exec edunova-db psql -U postgres -d postgres -c "CREATE EXTENSION IF NOT EXISTS unaccent; CREATE EXTENSION IF NOT EXISTS pg_trgm;" 2>&1 | Out-Null

if ($publicSql) {
  Write-Host ("      Importation base complete : {0}" -f $publicSql.Name) -ForegroundColor Cyan
  if ($authSql) {
    docker cp $authSql.FullName "edunova-db:/tmp/kit_auth.sql" | Out-Null
    docker exec edunova-db psql -U postgres -d postgres -f /tmp/kit_auth.sql 2>&1 | Out-Null
    docker exec edunova-db rm -f /tmp/kit_auth.sql 2>$null | Out-Null
  }
  docker cp $publicSql.FullName "edunova-db:/tmp/kit_public.sql" | Out-Null
  docker exec edunova-db psql -U postgres -d postgres -f /tmp/kit_public.sql 2>&1 | Out-Null
  docker exec edunova-db rm -f /tmp/kit_public.sql 2>$null | Out-Null
} elseif ($schemaSql) {
  Write-Host ("      Importation schema vierge : {0}" -f $schemaSql.Name) -ForegroundColor Cyan
  docker cp $schemaSql.FullName "edunova-db:/tmp/kit_schema.sql" | Out-Null
  docker exec edunova-db psql -U postgres -d postgres -f /tmp/kit_schema.sql 2>&1 | Out-Null
  docker exec edunova-db rm -f /tmp/kit_schema.sql 2>$null | Out-Null
} elseif ($genericSql) {
  Write-Host ("      Importation fichier SQL : {0}" -f $genericSql.Name) -ForegroundColor Cyan
  docker cp $genericSql.FullName "edunova-db:/tmp/kit_generic.sql" | Out-Null
  docker exec edunova-db psql -U postgres -d postgres -f /tmp/kit_generic.sql 2>&1 | Out-Null
  docker exec edunova-db rm -f /tmp/kit_generic.sql 2>$null | Out-Null
} else {
  Write-Host "      [Note] Aucun fichier .sql trouve dans $kitDbDir (base laissee vierge)." -ForegroundColor Yellow
}

# Recharger le schema API PostgREST et redemarrer les services applicatifs
docker exec edunova-db psql -U postgres -d postgres -c "NOTIFY pgrst, 'reload schema';" 2>$null | Out-Null
docker compose -f docker-compose.local.yml --env-file .env.local restart edunova-rest edunova-app 2>&1 | Out-Null
$ErrorActionPreference = $prevErr

# 10. Planifier la sauvegarde quotidienne automatique a 17h00
Write-Host "[8/8] Configuration de la sauvegarde quotidienne automatique (17h00)..." -ForegroundColor Yellow
if (-not $SkipDailyBackupTask) {
  try {
    $action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$InstallDir\deploy\local-lan\backup-local.ps1`"" -WorkingDirectory $InstallDir
    $trigger = New-ScheduledTaskTrigger -Daily -At 17:00
    Register-ScheduledTask -TaskName "EduNovaPro-Backup-Quotidien" -Action $action -Trigger $trigger -RunLevel Highest -Force | Out-Null
    Write-Host "      Tache planifiee 'EduNovaPro-Backup-Quotidien' activee (tous les jours a 17h00)." -ForegroundColor Green
  } catch {
    Write-Host "      [Note] Tache planifiee ignoree (vous pouvez lancer backup-local.ps1 manuellement)." -ForegroundColor Yellow
  }
}

# Verification complete finale
& powershell -ExecutionPolicy Bypass -File ".\deploy\local-lan\verify-local.ps1"

$pgPassDisplay = if ($pgPassLine) { $pgPassLine.Substring("POSTGRES_PASSWORD=".Length).Trim() } else { "(voir .env.local)" }
Write-Host "========================================================================" -ForegroundColor Green
Write-Host "  INSTALLATION CLIENT TERMINEE AVEC SUCCES !" -ForegroundColor Green
Write-Host "========================================================================" -ForegroundColor Green
Write-Host "  Application (ce PC)    : http://localhost:3000" -ForegroundColor White
if ($Mode -eq "lan") {
  Write-Host "  Autres PC / Tablettes  : http://${LanIp}:3000" -ForegroundColor White
  if ($Hostname) {
    Write-Host "  Nom reseau (.local)    : http://${Hostname}.local:3000" -ForegroundColor Cyan
    Write-Host "    (Executez '.\deploy\local-lan\set-lan-hostname.ps1 -Hostname $Hostname' puis redemarrez pour activer .local)" -ForegroundColor Gray
  }
}
Write-Host ""
Write-Host "  Identifiants DBeaver Community (PC Serveur uniquement) :" -ForegroundColor Yellow
Write-Host "    Host     : 127.0.0.1   | Port : 5432" -ForegroundColor White
Write-Host "    Database : postgres    | User : postgres" -ForegroundColor White
Write-Host "    Password : $pgPassDisplay" -ForegroundColor White
Write-Host "========================================================================" -ForegroundColor Green
Write-Host ""
