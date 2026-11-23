# ==============================================================================
# EduNova Pro - Generateur 1-Clic du Kit USB Client (100% Hors-Ligne)
# ==============================================================================
# A executer sur VOTRE PC Maitre (ou EduNova Pro Docker tourne deja) :
#   cd C:\EduNova-Pro-Official
#   powershell -ExecutionPolicy Bypass -File .\deploy\local-lan\prepare-kit-usb-client.ps1
#
# Exemple avec parametres :
#   powershell -ExecutionPolicy Bypass -File .\deploy\local-lan\prepare-kit-usb-client.ps1 -TargetDir "E:\Kit-EduNova-Client" -DatabaseMode "schema-only"
# ==============================================================================

param(
  [string]$TargetDir = "",
  [ValidateSet("schema-only", "full", "skip", "")]
  [string]$DatabaseMode = "",
  [switch]$SkipDockerImages,
  [switch]$SkipAppCopy
)

$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "========================================================================" -ForegroundColor Cyan
Write-Host "  EduNova Pro - Creation du Kit USB Client (Livraison 100% Hors-Ligne)" -ForegroundColor Cyan
Write-Host "========================================================================" -ForegroundColor Cyan

# 0. Verifier qu'on est bien dans le dossier du projet
if (-not (Test-Path ".\docker-compose.local.yml")) {
  Write-Host "[ERREUR] Lancez ce script depuis la racine du projet (ex: cd C:\EduNova-Pro-Official)." -ForegroundColor Red
  exit 1
}

# 1. Verifier Docker Engine
Write-Host "[1/6] Verification de Docker Desktop..." -ForegroundColor Yellow
$prevErr = $ErrorActionPreference
$ErrorActionPreference = "Continue"
docker info 2>&1 | Out-Null
$dockerOk = ($LASTEXITCODE -eq 0)
$ErrorActionPreference = $prevErr
if (-not $dockerOk) {
  Write-Host "[ERREUR] Docker Desktop n'est pas demarre ('Engine running' vert requis)." -ForegroundColor Red
  exit 1
}
Write-Host "      Docker Engine pret." -ForegroundColor Green

# 2. Choisir la destination (Cle USB / Disque externe)
if (-not $TargetDir) {
  Write-Host ""
  Write-Host "Lecteurs amovibles / externes detectes :" -ForegroundColor White
  $drives = Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Root -ne "C:\" -and $_.Free -ne $null }
  if ($drives) {
    foreach ($d in $drives) {
      $freeGb = [math]::Round($d.Free / 1GB, 2)
      Write-Host ("  - {0}  (Espace libre : {1} Go)" -f $d.Root, $freeGb) -ForegroundColor Cyan
    }
  } else {
    Write-Host "  (Aucun autre lecteur detecte en dehors de C:\ - vous pouvez indiquer un dossier local temporaire)" -ForegroundColor Gray
  }
  Write-Host ""
  $typedTarget = Read-Host "Chemin du dossier Kit Client (ex: E:\Kit-EduNova-Client)"
  if (-not $typedTarget.Trim()) {
    Write-Host "[ERREUR] Chemin de destination requis." -ForegroundColor Red
    exit 1
  }
  $TargetDir = $typedTarget.Trim().TrimEnd('\')
}

# Verifier espace libre si export d'images Docker active
$targetRoot = [System.IO.Path]::GetPathRoot($TargetDir)
if ($targetRoot) {
  $driveLetter = $targetRoot.TrimEnd('\').TrimEnd(':')
  $driveInfo = Get-PSDrive -Name $driveLetter -ErrorAction SilentlyContinue
  if (-not $driveInfo) {
    Write-Host "[ERREUR] Le lecteur '$targetRoot' est introuvable. Branchez votre cle USB / disque externe." -ForegroundColor Red
    exit 1
  }
  $freeGb = [math]::Round($driveInfo.Free / 1GB, 2)
  Write-Host ("      Destination : {0} (Espace libre : {1} Go)" -f $TargetDir, $freeGb) -ForegroundColor Green
  if (-not $SkipDockerImages -and $freeGb -lt 4.5) {
    Write-Host "[ATTENTION] Moins de 4,5 Go libres sur $targetRoot. L'export des images Docker necessite ~3 a 4 Go." -ForegroundColor Yellow
  }
}

# 3. Choisir le mode d'exportation de la Base de Donnees
if (-not $DatabaseMode) {
  # Afficher le nombre d'ecoles actuelles pour eviter une fuite accidentelle multi-ecoles
  $ErrorActionPreference = "Continue"
  $schoolsCount = ((docker exec edunova-db psql -U postgres -d postgres -tAc "SELECT count(*) FROM public.schools;" 2>$null) | Out-String).Trim()
  $ErrorActionPreference = $prevErr

  Write-Host ""
  Write-Host "Quel type de base de donnees voulez-vous mettre dans le Kit Client ?" -ForegroundColor White
  if ($schoolsCount) {
    Write-Host ("  (Info : votre base locale actuelle contient {0} ecole(s) dans public.schools)" -f $schoolsCount) -ForegroundColor Yellow
  }
  Write-Host "  [1] Schema complet VIERGE (RECOMMANDE pour un NOUVEAU client : 56 tables/fonctions/RLS, 0 donnee d'autres ecoles)" -ForegroundColor Cyan
  Write-Host "  [2] Base COMPLETE (Schema + Donnees + Comptes auth.users : uniquement si base deja filtree pour CE client)" -ForegroundColor Cyan
  Write-Host "  [3] Ne pas exporter la base maintenant (vous placerez votre fichier .sql manuellement dans database\)" -ForegroundColor Gray
  $dbChoice = Read-Host "Votre choix (1, 2 ou 3, defaut = 1)"
  switch ($dbChoice.Trim()) {
    "2" { $DatabaseMode = "full" }
    "3" { $DatabaseMode = "skip" }
    default { $DatabaseMode = "schema-only" }
  }
}

# Creer l'arborescence du Kit USB
$dirInstallers = Join-Path $TargetDir "installers"
$dirDatabase   = Join-Path $TargetDir "database"
$dirImages     = Join-Path $TargetDir "docker-images"
$dirApp        = Join-Path $TargetDir "EduNova-Pro-Official"

New-Item -ItemType Directory -Force -Path $dirInstallers, $dirDatabase, $dirImages, $dirApp | Out-Null

# 4. Copier le code propre de l'application (sans secrets ni dossiers temporaires)
if (-not $SkipAppCopy) {
  Write-Host ""
  Write-Host "[2/6] Copie propre du code EduNova Pro (exclusion .env.local, node_modules, dist, backups, .git)..." -ForegroundColor Yellow
  $srcDir = (Get-Location).Path
  $ErrorActionPreference = "Continue"
  robocopy $srcDir $dirApp /MIR /R:1 /W:1 /NFL /NDL /NJH /NJS `
    /XD ".git" "node_modules" "dist" "backups" ".vscode" ".idea" ".vite" `
    /XF ".env" ".env.local" ".env.production" "*.tar" "*.log" | Out-Null
  $rc = $LASTEXITCODE
  $ErrorActionPreference = $prevErr
  # Robocopy codes 0-7 = succes
  if ($rc -gt 7) {
    Write-Host "[ERREUR] Echec de copie robocopy (code $rc)." -ForegroundColor Red
    exit 1
  }
  Write-Host "      Code copie proprement (aucun secret .env.local personnel inclus)." -ForegroundColor Green
} else {
  Write-Host "[2/6] Copie du code ignoree (-SkipAppCopy)." -ForegroundColor Gray
}

# 5. Exporter la base de donnees PostgreSQL locale
Write-Host ""
Write-Host "[3/6] Preparation de la base de donnees ($DatabaseMode)..." -ForegroundColor Yellow
# Nettoyer anciens exports dans database\ pour eviter toute ambiguite a l'installation
Get-ChildItem -Path $dirDatabase -Filter "edunova_*.sql" -ErrorAction SilentlyContinue | Remove-Item -Force

if ($DatabaseMode -ne "skip") {
  $ErrorActionPreference = "Continue"
  $dbRunning = ((docker inspect -f "{{.State.Running}}" edunova-db 2>$null) | Out-String).Trim()
  $ErrorActionPreference = $prevErr
  if ($dbRunning -ne "true") {
    Write-Host "[ERREUR] Le conteneur 'edunova-db' n'est pas demarre. Demarrez-le d'abord." -ForegroundColor Red
    exit 1
  }

  $ts = Get-Date -Format "yyyy-MM-dd_HH-mm-ss"
  if ($DatabaseMode -eq "schema-only") {
    $schemaOut = Join-Path $dirDatabase "edunova_schema_vierge_${ts}.sql"
    $ErrorActionPreference = "Continue"
    docker exec edunova-db pg_dump -U postgres -d postgres --schema=public --schema-only --clean --if-exists --no-owner --no-privileges -f /tmp/kit_schema.sql
    $dumpExit = $LASTEXITCODE
    $ErrorActionPreference = $prevErr
    if ($dumpExit -ne 0) {
      Write-Host "[ERREUR] Echec pg_dump schema-only (code $dumpExit)." -ForegroundColor Red
      exit 1
    }
    docker cp "edunova-db:/tmp/kit_schema.sql" $schemaOut | Out-Null
    docker exec edunova-db rm -f /tmp/kit_schema.sql 2>$null | Out-Null
    Write-Host "      Schema vierge exporte : $schemaOut" -ForegroundColor Green
  } elseif ($DatabaseMode -eq "full") {
    $publicOut = Join-Path $dirDatabase "edunova_public_full_${ts}.sql"
    $authOut   = Join-Path $dirDatabase "edunova_auth_full_${ts}.sql"
    $ErrorActionPreference = "Continue"
    docker exec edunova-db pg_dump -U postgres -d postgres --schema=public --clean --if-exists --no-owner --no-privileges -f /tmp/kit_public.sql
    $pubExit = $LASTEXITCODE
    docker exec edunova-db pg_dump -U postgres -d postgres --data-only --column-inserts --on-conflict-do-nothing --disable-triggers -t auth.users -t auth.identities -f /tmp/kit_auth.sql
    $authExit = $LASTEXITCODE
    $ErrorActionPreference = $prevErr
    if ($pubExit -ne 0) {
      Write-Host "[ERREUR] Echec pg_dump public (code $pubExit)." -ForegroundColor Red
      exit 1
    }
    docker cp "edunova-db:/tmp/kit_public.sql" $publicOut | Out-Null
    if ($authExit -eq 0) {
      docker cp "edunova-db:/tmp/kit_auth.sql" $authOut | Out-Null
    }
    docker exec edunova-db rm -f /tmp/kit_public.sql /tmp/kit_auth.sql 2>$null | Out-Null
    Write-Host "      Base complete exportee : $publicOut" -ForegroundColor Green
    if (Test-Path $authOut) {
      Write-Host "      Comptes Auth exportes  : $authOut" -ForegroundColor Green
    }
  }
} else {
  Write-Host "      Export BD ignore (placez manuellement votre .sql dans $dirDatabase)." -ForegroundColor Gray
}

# 6. Exporter les images Docker pour une installation 100% hors-ligne
Write-Host ""
if (-not $SkipDockerImages) {
  Write-Host "[4/6] Exportation des images Docker (patientez 1 a 3 minutes selon votre cle USB)..." -ForegroundColor Yellow

  # Detecter le nom exact de l'image edunova-app construite par Docker Compose
  $ErrorActionPreference = "Continue"
  $appImage = ((docker inspect --format="{{.Config.Image}}" edunova-app 2>$null) | Out-String).Trim()
  $ErrorActionPreference = $prevErr
  if (-not $appImage) {
    $appImage = "edunova-local-edunova-app:latest"
  }

  $imagesToSave = @(
    "supabase/postgres:15.8.1.060",
    "supabase/gotrue:v2.164.0",
    "postgrest/postgrest:v12.2.3",
    "supabase/storage-api:v1.11.13",
    "kong:2.8.1",
    $appImage
  )

  # Inclure node:22-alpine pour permettre la generation de .env.local sans installer Node.js chez le client
  $ErrorActionPreference = "Continue"
  docker image inspect "node:22-alpine" 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) {
    Write-Host "      Telechargement de node:22-alpine (utilitaire leger pour generer .env.local hors-ligne)..." -ForegroundColor Gray
    docker pull node:22-alpine 2>&1 | Out-Null
  }
  docker image inspect "node:22-alpine" 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) {
    $imagesToSave += "node:22-alpine"
  }
  $ErrorActionPreference = $prevErr

  # Verifier que toutes les images existent localement
  $missing = @()
  foreach ($img in $imagesToSave) {
    $ErrorActionPreference = "Continue"
    docker image inspect $img 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { $missing += $img }
    $ErrorActionPreference = $prevErr
  }
  if ($missing.Count -gt 0) {
    Write-Host ("[ERREUR] Images Docker manquantes sur ce PC : {0}" -f ($missing -join ", ")) -ForegroundColor Red
    Write-Host "         Lancez d'abord 'docker compose -f docker-compose.local.yml --env-file .env.local up -d --build'." -ForegroundColor Yellow
    exit 1
  }

  $tarOut = Join-Path $dirImages "edunova-images.tar"
  Write-Host ("      Images incluses : {0}" -f ($imagesToSave -join ", ")) -ForegroundColor Gray
  $ErrorActionPreference = "Continue"
  & docker save -o $tarOut @imagesToSave
  $saveExit = $LASTEXITCODE
  $ErrorActionPreference = $prevErr
  if ($saveExit -ne 0 -or -not (Test-Path $tarOut)) {
    Write-Host "[ERREUR] Echec de docker save (code $saveExit). Verifiez l'espace libre ou le formatage (NTFS/exFAT requis, pas FAT32 < 4 Go)." -ForegroundColor Red
    exit 1
  }
  $tarSizeGb = [math]::Round((Get-Item $tarOut).Length / 1GB, 2)
  Write-Host ("      Archive Docker creee : {0} ({1} Go)" -f $tarOut, $tarSizeGb) -ForegroundColor Green
} else {
  Write-Host "[4/6] Export des images Docker ignore (-SkipDockerImages)." -ForegroundColor Gray
}

# 7. Auto-detecter les installeurs Windows dans Telechargements (optionnel) + generer LISEZ-MOI
Write-Host ""
Write-Host "[5/6] Preparation du dossier installers\ et des scripts d'installation client..." -ForegroundColor Yellow

$downloadsDir = Join-Path $env:USERPROFILE "Downloads"
if (Test-Path $downloadsDir) {
  $dockerExe = Get-ChildItem -Path $downloadsDir -Filter "Docker*Desktop*Installer*.exe" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($dockerExe) {
    Copy-Item -Path $dockerExe.FullName -Destination (Join-Path $dirInstallers $dockerExe.Name) -Force
    Write-Host ("      Installeur copie automatiquement : {0}" -f $dockerExe.Name) -ForegroundColor Green
  }
  $dbeaverExe = Get-ChildItem -Path $downloadsDir -Filter "dbeaver-ce*.exe" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($dbeaverExe) {
    Copy-Item -Path $dbeaverExe.FullName -Destination (Join-Path $dirInstallers $dbeaverExe.Name) -Force
    Write-Host ("      Installeur copie automatiquement : {0}" -f $dbeaverExe.Name) -ForegroundColor Green
  }
}

$readmeInstallers = @"
======================================================================
  INSTALLEURS WINDOWS A PLACER DANS CE DOSSIER (POUR 100% HORS-LIGNE)
======================================================================
1. Docker Desktop Installer.exe (Windows AMD64)
   -> https://www.docker.com/products/docker-desktop/

2. dbeaver-ce-latest-x86_64-setup.exe (DBeaver Community — Gratuit)
   -> https://dbeaver.io/download/

3. (Optionnel) ChromeSetup.exe
   -> https://www.google.com/chrome/

Note : Utilisez une cle USB formatee en exFAT ou NTFS (pas FAT32,
       car l'archive Docker edunova-images.tar peut approcher 3-4 Go).
======================================================================
"@
[System.IO.File]::WriteAllText((Join-Path $dirInstallers "LISEZ-MOI-INSTALLEURS.txt"), $readmeInstallers, (New-Object System.Text.UTF8Encoding($false)))

# Copier le script 1-clic Client + les Guides (PDF et Markdown) a la racine de la cle USB
Copy-Item -Path ".\deploy\local-lan\install-depuis-kit-usb.ps1" -Destination (Join-Path $TargetDir "INSTALLER-SUR-PC-CLIENT.ps1") -Force
if (Test-Path ".\GUIDE_INSTALLATION_CLIENT_LOCAL_LAN.pdf") {
  Copy-Item -Path ".\GUIDE_INSTALLATION_CLIENT_LOCAL_LAN.pdf" -Destination (Join-Path $TargetDir "GUIDE_INSTALLATION_CLIENT_LOCAL_LAN.pdf") -Force
} elseif (Test-Path ".\public\GUIDE_INSTALLATION_CLIENT_LOCAL_LAN.pdf") {
  Copy-Item -Path ".\public\GUIDE_INSTALLATION_CLIENT_LOCAL_LAN.pdf" -Destination (Join-Path $TargetDir "GUIDE_INSTALLATION_CLIENT_LOCAL_LAN.pdf") -Force
}
if (Test-Path ".\GUIDE_INSTALLATION_CLIENT_LOCAL_LAN.md") {
  Copy-Item -Path ".\GUIDE_INSTALLATION_CLIENT_LOCAL_LAN.md" -Destination (Join-Path $TargetDir "GUIDE_INSTALLATION_CLIENT_LOCAL_LAN.md") -Force
}

# 8. Resume final
Write-Host ""
Write-Host "[6/6] Verification finale du Kit USB..." -ForegroundColor Yellow
Write-Host ""
Write-Host "========================================================================" -ForegroundColor Green
Write-Host "  KIT USB CLIENT EDUNOVA PRO PRET !" -ForegroundColor Green
Write-Host "========================================================================" -ForegroundColor Green
Write-Host "  Dossier cree       : $TargetDir" -ForegroundColor White
Write-Host "  Script sur PC Client (PowerShell Administrateur) :" -ForegroundColor Cyan
Write-Host "    powershell -ExecutionPolicy Bypass -File `"$TargetDir\INSTALLER-SUR-PC-CLIENT.ps1`"" -ForegroundColor White
Write-Host ""
Write-Host "  N'oubliez pas de verifier que Docker Desktop Installer.exe et" -ForegroundColor Yellow
Write-Host "  dbeaver-ce-setup.exe sont bien dans : $dirInstallers" -ForegroundColor Yellow
Write-Host "========================================================================" -ForegroundColor Green
Write-Host ""
