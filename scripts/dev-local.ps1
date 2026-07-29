# Sobe o ambiente local completo: Redis, painel e worker.
#
# O PostgreSQL foi instalado como servico do Windows e ja inicia sozinho com a
# maquina. O Redis e uma build portatil, entao precisa ser iniciado aqui.
#
#   .\scripts\dev-local.ps1

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$redisDir = "$env:LOCALAPPDATA\secretaria-ia\redis\Redis-8.8.1-Windows-x64-msys2"

# --- PostgreSQL -------------------------------------------------------------

$pg = Get-Service -Name "postgresql-x64-16" -ErrorAction SilentlyContinue
if (-not $pg) {
    Write-Host "PostgreSQL nao encontrado. Instale com:" -ForegroundColor Red
    Write-Host '  winget install --id PostgreSQL.PostgreSQL.16 --custom "--unattendedmodeui minimal --superpassword postgres --serverport 5432"'
    exit 1
}
if ($pg.Status -ne "Running") {
    Write-Host "Iniciando PostgreSQL..." -ForegroundColor Cyan
    Start-Service $pg.Name
}
Write-Host "PostgreSQL: OK" -ForegroundColor Green

# --- Redis ------------------------------------------------------------------

$redisUp = $false
if (Test-Path "$redisDir\redis-cli.exe") {
    $ping = & "$redisDir\redis-cli.exe" -p 6379 ping 2>$null
    $redisUp = ($ping -eq "PONG")
}

if (-not $redisUp) {
    if (-not (Test-Path "$redisDir\redis-server.exe")) {
        Write-Host "Redis nao encontrado em $redisDir" -ForegroundColor Red
        Write-Host "Baixe a build portatil em https://github.com/redis-windows/redis-windows/releases"
        Write-Host "e extraia para $env:LOCALAPPDATA\secretaria-ia\redis"
        exit 1
    }
    Write-Host "Iniciando Redis..." -ForegroundColor Cyan
    Start-Process -FilePath "$redisDir\redis-server.exe" `
        -ArgumentList "--port 6379 --save ''" `
        -WorkingDirectory $redisDir -WindowStyle Hidden
    Start-Sleep -Seconds 3
}
Write-Host "Redis: OK" -ForegroundColor Green

# --- Aplicacao --------------------------------------------------------------

# O worker roda em um processo separado do Next.js. Sem ele as mensagens
# chegam e ficam gravadas, mas a secretaria nunca responde.
Write-Host "`nAbrindo painel e worker em janelas separadas..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root'; npm run dev"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root'; npm run dev:worker"

Write-Host "`nPainel:  http://localhost:3000" -ForegroundColor Green
Write-Host "Login:   demo@empresa.com.br / demo123"
Write-Host "Admin:   admin@secretaria.ia / admin123`n"
