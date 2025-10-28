# VOC Monitoring System Setup Guide

This guide will help you set up the complete VOC monitoring system on your local machine.

## Prerequisites

### Required Software

1. **Docker & Docker Compose**
   - Docker Desktop (Windows/Mac) or Docker Engine (Linux)
   - Docker Compose v2.0+

2. **Node.js & npm**
   - Node.js 20.x or later
   - npm 9.x or later

3. **Python 3.11+** (for edge agent)
   - Python 3.11 or later
   - pip package manager

4. **Hyperledger Fabric Binaries**
   ```bash
   # Download Fabric binaries
   curl -sSL https://bit.ly/2ysbOFE | bash -s -- 2.5.4 1.5.7
   
   # Add to PATH
   export PATH=$PWD/bin:$PATH
   ```

### System Requirements

- **RAM**: 8GB minimum, 16GB recommended
- **Storage**: 10GB free space
- **CPU**: 4 cores recommended
- **OS**: Windows 10+, macOS 10.15+, or Linux (Ubuntu 20.04+)

## Quick Start

### 1. Clone and Setup

```bash
# Clone the repository
git clone <repository-url>
cd vpp-voc-monitor

# Make scripts executable
chmod +x scripts/*.sh
```

### 2. Install Dependencies

```bash
# Install chaincode dependencies
cd fabric/chaincode
npm install

# Install API dependencies
cd ../../services/api
npm install

# Install web dependencies
cd ../../web
npm install

# Install edge agent dependencies
cd ../../edge-pi
pip install -r requirements.txt
```

### 3. Start the System

```bash
# Start all services
./scripts/start-local.sh
```

This will:
- Generate Fabric crypto materials
- Create network configuration
- Start all Docker containers
- Set up the blockchain network
- Initialize the ledger

### 4. Access Services

Once started, access the following services:

- **Dashboard**: http://localhost:3000
- **API**: http://localhost:3001
- **Grafana**: http://localhost:3002 (admin/admin)
- **Prometheus**: http://localhost:9091

## Manual Setup (Alternative)

If you prefer to set up components individually:

### 1. Start Infrastructure

```bash
# Start only infrastructure services
docker-compose up -d postgres mqtt-broker prometheus grafana
```

### 2. Setup Fabric Network

```bash
# Generate crypto materials
cd fabric/network
cryptogen generate --config=crypto-config.yaml --output="crypto-config"

# Generate genesis block
configtxgen -profile TwoOrgsOrdererGenesis -channelID system-channel -outputBlock genesis.block

# Generate channel configuration
configtxgen -profile TwoOrgsChannel -channelID vocchannel -outputCreateChannelTx vocchannel.tx

# Generate anchor peer updates
configtxgen -profile TwoOrgsChannel -channelID vocchannel -outputAnchorPeersUpdate OperatorMSPanchors.tx -asOrg OperatorMSP
configtxgen -profile TwoOrgsChannel -channelID vocchannel -outputAnchorPeersUpdate QualityMSPanchors.tx -asOrg QualityMSP
```

### 3. Start Fabric Services

```bash
# Start Fabric services
docker-compose up -d orderer.example.com peer0.operator.example.com peer0.quality.example.com cli
```

### 4. Setup Channel and Chaincode

```bash
# Create channel
docker exec cli peer channel create -o orderer.example.com:7050 -c vocchannel -f /opt/gopath/src/github.com/hyperledger/fabric/peer/channel-artifacts/vocchannel.tx --tls --cafile /opt/gopath/src/github.com/hyperledger/fabric/peer/crypto/ordererOrganizations/example.com/orderers/orderer.example.com/msp/tlscacerts/tlsca.example.com-cert.pem

# Join channel
docker exec cli peer channel join -b vocchannel.block

# Install chaincode
docker exec cli peer chaincode install -n vocmonitoring -v 1.0 -p github.com/chaincode/voc-monitoring

# Instantiate chaincode
docker exec cli peer chaincode instantiate -o orderer.example.com:7050 --tls --cafile /opt/gopath/src/github.com/hyperledger/fabric/peer/crypto/ordererOrganizations/example.com/orderers/orderer.example.com/msp/tlscacerts/tlsca.example.com-cert.pem -C vocchannel -n vocmonitoring -v 1.0 -c '{"Args":["InitLedger"]}' -P "OR('OperatorMSP.member','QualityMSP.member')"
```

### 5. Start Application Services

```bash
# Start API service
cd services/api
npm run dev

# Start web dashboard (in another terminal)
cd web
npm start
```

## Configuration

### Environment Variables

Create `.env` files in the respective service directories:

**services/api/.env:**
```env
NODE_ENV=development
PORT=3001
FABRIC_USER=appUser
CHANNEL_NAME=vocchannel
CHAINCODE_NAME=vocmonitoring
MQTT_BROKER_URL=mqtt://mqtt-broker:1883
ENCRYPTION_KEY_SEED=dev-seed-change-in-production
```

**edge-pi/.env:**
```env
DEVICE_ID=pi-001
SAMPLING_HZ=1.0
MQTT_BROKER=mqtt-broker
MQTT_PORT=1883
ENCRYPTION_KEY_SEED=dev-seed-change-in-production
```

### Calibration

The edge agent uses calibration data from `edge-pi/calibration.json`. This file contains sensor calibration coefficients and should be updated for production use.

## Testing

### Run Tests

```bash
# API tests
cd services/api
npm test

# Chaincode tests
cd fabric/chaincode
npm test

# Edge agent tests
cd edge-pi
python -m pytest
```

### Test Data Ingestion

```bash
# Start edge agent
cd edge-pi
python src/main.py

# Or use the API directly
curl -X POST http://localhost:3001/api/v1/ingest \
  -H "Content-Type: application/json" \
  -d '{
    "recordId": "test-001",
    "deviceId": "test-device",
    "timestamp": "2024-01-01T00:00:00Z",
    "process": {
      "exposureDuration_s": 4,
      "lightIntensity_pct": 80,
      "layerThickness_um": 50
    },
    "sensors": {
      "voc_ppb": 1500,
      "resinTemp_C": 25.0,
      "ambientTemp_C": 22.0,
      "ambientRH_pct": 45.0
    },
    "calibration": {
      "sensorType": "SGP40",
      "calibrationVersion": "v1.0.0",
      "calibrationHash_sha256": "abcd1234..."
    },
    "edge": {
      "payloadHash_sha256": "abcd1234...",
      "encryption": "AES-256",
      "fwVersion": "1.0.0"
    }
  }'
```

## Troubleshooting

### Common Issues

1. **Port conflicts**
   ```bash
   # Check what's using the ports
   netstat -tulpn | grep :3000
   lsof -i :3000
   ```

2. **Docker issues**
   ```bash
   # Check Docker status
   docker info
   docker-compose ps
   
   # View logs
   docker-compose logs -f [service-name]
   ```

3. **Fabric network issues**
   ```bash
   # Check if crypto materials exist
   ls -la fabric/network/crypto-config/
   
   # Regenerate if needed
   cd fabric/network
   cryptogen generate --config=crypto-config.yaml --output="crypto-config"
   ```

4. **Permission issues**
   ```bash
   # Make scripts executable
   chmod +x scripts/*.sh
   
   # Fix Docker permissions (Linux)
   sudo usermod -aG docker $USER
   ```

### Reset Everything

```bash
# Stop all services
./scripts/stop-local.sh

# Remove all data
docker-compose down -v
docker system prune -a

# Remove generated files
rm -rf fabric/network/crypto-config/
rm -f fabric/network/*.block
rm -f fabric/network/*.tx

# Restart
./scripts/start-local.sh
```

## Production Deployment

For production deployment, see [DEPLOYMENT.md](docs/DEPLOYMENT.md) for detailed instructions including:

- Kubernetes deployment
- Security hardening
- Monitoring setup
- Backup procedures
- Scaling considerations

## Support

- **Documentation**: See `docs/` directory
- **Issues**: Create an issue in the repository
- **Logs**: Check `docker-compose logs` for service logs
