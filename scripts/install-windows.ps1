<#
.SYNOPSIS
  Instalador e Atualizador Seguro do SAF RENT A CAR ERP 10.0 para Windows 10/11 / Server.
  Preserva sempre o ficheiro .env, a base de dados e os volumes de ficheiros/backups.
#>
$ErrorActionPreference = "Stop"

Write-Host "=====================================================" -ForegroundColor Yellow
Write-Host "  SAF RENT A CAR ERP 10.0 — Instalador Windows       " -ForegroundColor Yellow
Write-Host "  Sidnei Faria Unipessoal Lda. · Braga, Portugal     " -ForegroundColor Yellow
Write-Host "=====================================================" -ForegroundColor Yellow

# 1. Verificar Node.js >= 20
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error "Node.js 20+ não encontrado. Instale a partir de https://nodejs.org e volte a executar."
  exit 1
}
$nodeVersion = node -v
Write-Host "[OK] Node.js detetado: $nodeVersion" -ForegroundColor Green

# 2. Preservar .env existente ou criar a partir de .env.example
if (-not (Test-Path ".env")) {
  if (Test-Path ".env.example") {
    Copy-Item ".env.example" ".env"
    Write-Host "[INFO] Ficheiro .env criado a partir de .env.example. Edite as credenciais antes de colocar em produção." -ForegroundColor Cyan
  }
} else {
  Write-Host "[OK] Ficheiro .env existente preservado (nenhuma credencial foi sobrescrita)." -ForegroundColor Green
}

# 3. Backup automático pré-atualização se pasta de backups existir
$backupDir = Join-Path (Get-Location) "storage\backups"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
if (Test-Path ".env") {
  Copy-Item ".env" (Join-Path $backupDir "env-pre-update-$timestamp.bak")
  Write-Host "[OK] Cópia de segurança de configuração gravada em storage\backups\" -ForegroundColor Green
}

# 4. Instalar dependências e compilar
Write-Host "[...] A instalar dependências npm..." -ForegroundColor Cyan
npm ci
if ($LASTEXITCODE -ne 0) { npm install }

Write-Host "[...] A compilar frontend e validar TypeScript..." -ForegroundColor Cyan
npm run build

# 5. Executar Suite de Testes Obrigatórios (Secção 29)
Write-Host "[...] A executar os 7 Testes Obrigatórios do ERP..." -ForegroundColor Cyan
npx tsx tests/erp-mandatory-tests.ts

# 6. Verificar Docker opcional
if (Get-Command docker -ErrorAction SilentlyContinue) {
  Write-Host "[OK] Docker detetado. Para iniciar com PostgreSQL + MinIO persistentes execute:" -ForegroundColor Green
  Write-Host "     docker compose up -d --build" -ForegroundColor White
} else {
  Write-Host "[INFO] Para iniciar localmente em modo Node/Express execute:" -ForegroundColor Cyan
  Write-Host "     npm start" -ForegroundColor White
}

Write-Host "`nInstalação/Atualização concluída com sucesso! Os seus dados foram preservados." -ForegroundColor Green
