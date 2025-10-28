@echo off
REM Fabric Environment Setup Script
REM Run this script to add Fabric binaries to your PATH

echo Setting up Hyperledger Fabric environment...

REM Get the current directory (where this script is located)
set FABRIC_BIN_PATH=%~dp0fabric-binaries\bin

REM Add to PATH for current session
set PATH=%PATH%;%FABRIC_BIN_PATH%

REM Add to PATH permanently for user
setx PATH "%PATH%;%FABRIC_BIN_PATH%" /M

echo Fabric binaries added to PATH: %FABRIC_BIN_PATH%
echo.
echo Testing installation...
cryptogen version
configtxgen --version
echo.
echo Installation complete! You can now use cryptogen and configtxgen commands.
echo Note: You may need to restart your terminal for the PATH changes to take effect.
