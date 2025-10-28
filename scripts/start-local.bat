@echo off
REM Windows batch script to start VOC Monitoring System

echo Starting VOC Monitoring System...

REM Check if Docker is running
docker info >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Docker is not running. Please start Docker and try again.
    exit /b 1
)

REM Check if required tools are installed
where cryptogen >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] cryptogen not found. Please install Hyperledger Fabric binaries.
    exit /b 1
)

where configtxgen >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] configtxgen not found. Please install Hyperledger Fabric binaries.
    exit /b 1
)

echo [INFO] Generating crypto materials...
cd fabric\network
cryptogen generate --config=crypto-config.yaml --output="crypto-config"

echo [INFO] Generating genesis block...
configtxgen -profile TwoOrgsOrdererGenesis -channelID system-channel -outputBlock genesis.block

echo [INFO] Generating channel configuration...
configtxgen -profile TwoOrgsChannel -channelID vocchannel -outputCreateChannelTx vocchannel.tx

echo [INFO] Generating anchor peer updates...
configtxgen -profile TwoOrgsChannel -channelID vocchannel -outputAnchorPeersUpdate OperatorMSPanchors.tx -asOrg OperatorMSP
configtxgen -profile TwoOrgsChannel -channelID vocchannel -outputAnchorPeersUpdate QualityMSPanchors.tx -asOrg QualityMSP

cd ..\..

echo [INFO] Creating necessary directories...
if not exist "services\api\wallet" mkdir services\api\wallet
if not exist "services\api\logs" mkdir services\api\logs
if not exist "fabric\network\mosquitto\data" mkdir fabric\network\mosquitto\data
if not exist "fabric\network\mosquitto\log" mkdir fabric\network\mosquitto\log

echo [INFO] Starting services with Docker Compose...
docker-compose up -d

echo [INFO] Waiting for services to be ready...
timeout /t 30 /nobreak >nul

echo [INFO] Setting up Fabric network...
REM Wait for orderer to be ready
:wait_for_orderer
docker exec orderer.example.com ls /var/hyperledger/orderer/genesis.block >nul 2>&1
if %errorlevel% neq 0 (
    echo [WARNING] Waiting for orderer to be ready...
    timeout /t 5 /nobreak >nul
    goto wait_for_orderer
)

REM Create channel
echo [INFO] Creating channel...
docker exec cli peer channel create -o orderer.example.com:7050 -c vocchannel -f /opt/gopath/src/github.com/hyperledger/fabric/peer/channel-artifacts/vocchannel.tx --tls --cafile /opt/gopath/src/github.com/hyperledger/fabric/peer/crypto/ordererOrganizations/example.com/orderers/orderer.example.com/msp/tlscacerts/tlsca.example.com-cert.pem

REM Join channel
echo [INFO] Joining peers to channel...
docker exec cli peer channel join -b vocchannel.block

REM Install chaincode
echo [INFO] Installing chaincode...
docker exec cli peer chaincode install -n vocmonitoring -v 1.0 -p github.com/chaincode/voc-monitoring

REM Instantiate chaincode
echo [INFO] Instantiating chaincode...
docker exec cli peer chaincode instantiate -o orderer.example.com:7050 --tls --cafile /opt/gopath/src/github.com/hyperledger/fabric/peer/crypto/ordererOrganizations/example.com/orderers/orderer.example.com/msp/tlscacerts/tlsca.example.com-cert.pem -C vocchannel -n vocmonitoring -v 1.0 -c "{\"Args\":[\"InitLedger\"]}" -P "OR('OperatorMSP.member','QualityMSP.member')"

echo [INFO] VOC Monitoring System started successfully!
echo.
echo Services available at:
echo   Dashboard: http://localhost:3000
echo   API: http://localhost:3001
echo   Prometheus: http://localhost:9091
echo   Grafana: http://localhost:3002 (admin/admin)
echo.
echo To view logs: docker-compose logs -f [service-name]
echo To stop: .\scripts\stop-local.bat
