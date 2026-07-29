# Sobe a Evolution Go local (WhatsApp) na porta 8080.
#
# Compilada a partir do fonte em %LOCALAPPDATA%\secretaria-ia\evolution-go.
# Usa o mesmo PostgreSQL do sistema, nos bancos evogo_auth e evogo_users.
#
#   .\scripts\evolution-go.ps1

$ErrorActionPreference = "Stop"
$dir = "$env:LOCALAPPDATA\secretaria-ia\evolution-go"

if (-not (Test-Path "$dir\evolution-go.exe")) {
    Write-Host "Binario nao encontrado em $dir" -ForegroundColor Red
    Write-Host "Recompile com:"
    Write-Host '  $env:PATH = "C:\Program Files\Go\bin;<pasta do gcc>;$env:PATH"'
    Write-Host '  $env:CGO_ENABLED = "1"'
    Write-Host "  go build -o evolution-go.exe .\cmd\evolution-go"
    exit 1
}

# O PostgreSQL precisa estar de pe: a Evolution Go guarda sessao e credenciais nele.
$pg = Get-Service -Name "postgresql-x64-16" -ErrorAction SilentlyContinue
if ($pg -and $pg.Status -ne "Running") {
    Write-Host "Iniciando PostgreSQL..." -ForegroundColor Cyan
    Start-Service $pg.Name
}

$running = Get-Process -Name "evolution-go" -ErrorAction SilentlyContinue
if ($running) {
    Write-Host "Evolution Go ja esta rodando (PID $($running.Id))." -ForegroundColor Yellow
} else {
    # A flag -dev e o que faz o binario ler o arquivo .env; sem ela ele so
    # aceita variaveis de ambiente reais e sobe reclamando de banco ausente.
    Start-Process -FilePath "$dir\evolution-go.exe" -ArgumentList "-dev" `
        -WorkingDirectory $dir -WindowStyle Hidden `
        -RedirectStandardOutput "$env:TEMP\evolution-go.log" `
        -RedirectStandardError "$env:TEMP\evolution-go.err"
    Start-Sleep -Seconds 8
    Write-Host "Evolution Go iniciada." -ForegroundColor Green
}

$key = (Select-String -Path "$dir\.env" -Pattern "^GLOBAL_API_KEY=(.+)$").Matches.Groups[1].Value

Write-Host ""
Write-Host "API:     http://localhost:8080"
Write-Host "Manager: http://localhost:8080/manager/login"
Write-Host "Swagger: http://localhost:8080/swagger/index.html"
Write-Host "API Key: $key"
Write-Host ""
Write-Host "Logs: $env:TEMP\evolution-go.log e .err"
