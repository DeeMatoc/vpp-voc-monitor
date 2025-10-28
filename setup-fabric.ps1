# Fabric Environment Setup Script for PowerShell
# Run this script to add Fabric binaries to your PATH

Write-Host "Setting up Hyperledger Fabric environment..." -ForegroundColor Green

# Get the current directory (where this script is located)
$FabricBinPath = Join-Path $PSScriptRoot "fabric-binaries\bin"

# Add to PATH for current session
$env:PATH += ";$FabricBinPath"

# Add to PATH permanently for user
[Environment]::SetEnvironmentVariable("PATH", $env:PATH + ";$FabricBinPath", [EnvironmentVariableTarget]::User)

Write-Host "Fabric binaries added to PATH: $FabricBinPath" -ForegroundColor Yellow
Write-Host ""

Write-Host "Testing installation..." -ForegroundColor Cyan
try {
    cryptogen version
    configtxgen --version
    Write-Host ""
    Write-Host "✅ Installation complete! You can now use cryptogen and configtxgen commands." -ForegroundColor Green
    Write-Host "Note: You may need to restart your terminal for the PATH changes to take effect." -ForegroundColor Yellow
} catch {
    Write-Host "❌ Error testing installation: $($_.Exception.Message)" -ForegroundColor Red
}
