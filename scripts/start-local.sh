#!/bin/bash

set -e

echo "Starting VOC Monitoring System..."

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Function to print colored output
print_status() {
    echo -e "${GREEN}[INFO]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Check if Docker is running
if ! docker info > /dev/null 2>&1; then
    print_error "Docker is not running. Please start Docker and try again."
    exit 1
fi

# Check if required tools are installed
command -v cryptogen >/dev/null 2>&1 || { print_error "cryptogen not found. Please install Hyperledger Fabric binaries."; exit 1; }
command -v configtxgen >/dev/null 2>&1 || { print_error "configtxgen not found. Please install Hyperledger Fabric binaries."; exit 1; }

print_status "Generating crypto materials..."
cd fabric/network
cryptogen generate --config=crypto-config.yaml --output="crypto-config"

print_status "Generating genesis block..."
configtxgen -profile TwoOrgsOrdererGenesis -channelID system-channel -outputBlock genesis.block

print_status "Generating channel configuration..."
configtxgen -profile TwoOrgsChannel -channelID vocchannel -outputCreateChannelTx vocchannel.tx

print_status "Generating anchor peer updates..."
configtxgen -profile TwoOrgsChannel -channelID vocchannel -outputAnchorPeersUpdate OperatorMSPanchors.tx -asOrg OperatorMSP
configtxgen -profile TwoOrgsChannel -channelID vocchannel -outputAnchorPeersUpdate QualityMSPanchors.tx -asOrg QualityMSP

cd ../..

print_status "Creating necessary directories..."
mkdir -p services/api/wallet
mkdir -p services/api/logs
mkdir -p fabric/network/mosquitto/data
mkdir -p fabric/network/mosquitto/log

print_status "Starting services with Docker Compose..."
docker-compose up -d

print_status "Waiting for services to be ready..."
sleep 30

print_status "Setting up Fabric network..."
# Wait for orderer to be ready
until docker exec orderer.example.com ls /var/hyperledger/orderer/genesis.block > /dev/null 2>&1; do
    print_warning "Waiting for orderer to be ready..."
    sleep 5
done

# Create channel
print_status "Creating channel..."
docker exec cli peer channel create -o orderer.example.com:7050 -c vocchannel -f /opt/gopath/src/github.com/hyperledger/fabric/peer/channel-artifacts/vocchannel.tx --tls --cafile /opt/gopath/src/github.com/hyperledger/fabric/peer/crypto/ordererOrganizations/example.com/orderers/orderer.example.com/msp/tlscacerts/tlsca.example.com-cert.pem

# Join channel
print_status "Joining peers to channel..."
docker exec cli peer channel join -b vocchannel.block

# Install chaincode
print_status "Installing chaincode..."
docker exec cli peer chaincode install -n vocmonitoring -v 1.0 -p github.com/chaincode/voc-monitoring

# Instantiate chaincode
print_status "Instantiating chaincode..."
docker exec cli peer chaincode instantiate -o orderer.example.com:7050 --tls --cafile /opt/gopath/src/github.com/hyperledger/fabric/peer/crypto/ordererOrganizations/example.com/orderers/orderer.example.com/msp/tlscacerts/tlsca.example.com-cert.pem -C vocchannel -n vocmonitoring -v 1.0 -c '{"Args":["InitLedger"]}' -P "OR('OperatorMSP.member','QualityMSP.member')"

print_status "VOC Monitoring System started successfully!"
echo ""
echo "Services available at:"
echo "  Dashboard: http://localhost:3000"
echo "  API: http://localhost:3001"
echo "  Prometheus: http://localhost:9091"
echo "  Grafana: http://localhost:3002 (admin/admin)"
echo ""
echo "To view logs: docker-compose logs -f [service-name]"
echo "To stop: ./scripts/stop-local.sh"
