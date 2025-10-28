# Deployment Guide

This guide provides step-by-step instructions for deploying the VOC monitoring system in local development, staging, and production environments.

## Prerequisites

### Software Requirements

| Component | Version | Purpose |
|-----------|---------|---------|
| Docker | 24.x+ | Container runtime |
| Docker Compose | 2.x+ | Multi-container orchestration |
| Node.js | 20.x LTS | API service runtime |
| npm | 10.x+ | Node package manager |
| Python | 3.11+ | Edge agent runtime |
| Go | 1.21+ | Chaincode compilation |
| Hyperledger Fabric Binaries | 2.5.x | Fabric CLI tools |
| jq | 1.6+ | JSON processing |
| curl | Latest | HTTP client |

### Hardware Requirements

**Development (Local)**:
- CPU: 4 cores
- RAM: 8 GB
- Disk: 20 GB SSD
- Network: 10 Mbps

**Production**:
- Fabric Nodes: 8 cores, 16 GB RAM, 100 GB SSD each
- API Service: 4 cores, 8 GB RAM
- Edge Devices: Raspberry Pi 4 (4 GB)

### Install Fabric Binaries

```bash
# Download Fabric binaries and Docker images
curl -sSL https://bit.ly/2ysbOFE | bash -s -- 2.5.4 1.5.7

# Add to PATH
export PATH=$PATH:$PWD/fabric-samples/bin
export FABRIC_CFG_PATH=$PWD/fabric-samples/config

# Verify installation
peer version
orderer version
```

## Local Development Deployment

### One-Command Quickstart

```bash
# Clone repository
git clone https://github.com/yourusername/vpp-voc-monitor.git
cd vpp-voc-monitor

# Run automated setup
./scripts/start-local.sh
```

This script performs:
1. Generate Fabric crypto materials
2. Start Fabric network (orderer, peers, CA)
3. Create and join channel
4. Deploy chaincode
5. Start MQTT broker
6. Start API service
7. Start React dashboard
8. Initialize sample edge agent

### Manual Step-by-Step Deployment

#### Step 1: Generate Crypto Materials

```bash
cd fabric/network

# Generate crypto materials for organizations
cryptogen generate --config=./crypto-config.yaml --output=./crypto-config

# Generate genesis block and channel artifacts
configtxgen -profile OrdererGenesis -channelID system-channel -outputBlock ./genesis.block

# Generate channel transaction
configtxgen -profile VocChannel -outputCreateChannelTx ./vocchannel.tx -channelID vocchannel

# Generate anchor peer configs
configtxgen -profile VocChannel -outputAnchorPeersUpdate ./OperatorMSPanchors.tx \
  -channelID vocchannel -asOrg OperatorMSP

configtxgen -profile VocChannel -outputAnchorPeersUpdate ./QualityMSPanchors.tx \
  -channelID vocchannel -asOrg QualityMSP
```

#### Step 2: Start Fabric Network

```bash
# Start orderer and peers
docker-compose -f docker-compose-fabric.yaml up -d

# Wait for containers to be healthy
docker ps

# Expected output:
# - orderer.example.com
# - peer0.operator.example.com
# - peer0.quality.example.com
# - ca.operator.example.com
# - ca.quality.example.com
```

#### Step 3: Create and Join Channel

```bash
# Set environment variables for Operator peer
export CORE_PEER_LOCALMSPID="OperatorMSP"
export CORE_PEER_TLS_ROOTCERT_FILE=/path/to/crypto-config/peerOrganizations/operator.example.com/peers/peer0.operator.example.com/tls/ca.crt
export CORE_PEER_MSPCONFIGPATH=/path/to/crypto-config/peerOrganizations/operator.example.com/users/Admin@operator.example.com/msp
export CORE_PEER_ADDRESS=localhost:7051

# Create channel
peer channel create -o localhost:7050 -c vocchannel \
  -f ./vocchannel.tx --outputBlock ./vocchannel.block \
  --tls --cafile /path/to/orderer/tls/ca.crt

# Join Operator peer to channel
peer channel join -b ./vocchannel.block

# Switch to Quality peer
export CORE_PEER_LOCALMSPID="QualityMSP"
export CORE_PEER_TLS_ROOTCERT_FILE=/path/to/crypto-config/peerOrganizations/quality.example.com/peers/peer0.quality.example.com/tls/ca.crt
export CORE_PEER_MSPCONFIGPATH=/path/to/crypto-config/peerOrganizations/quality.example.com/users/Admin@quality.example.com/msp
export CORE_PEER_ADDRESS=localhost:8051

# Join Quality peer to channel
peer channel join -b ./vocchannel.block

# Update anchor peers
peer channel update -o localhost:7050 -c vocchannel \
  -f ./OperatorMSPanchors.tx --tls --cafile /path/to/orderer/tls/ca.crt

peer channel update -o localhost:7050 -c vocchannel \
  -f ./QualityMSPanchors.tx --tls --cafile /path/to/orderer/tls/ca.crt
```

#### Step 4: Package and Deploy Chaincode

```bash
cd ../chaincode

# Install dependencies
npm install

# Compile TypeScript
npm run build

# Package chaincode
cd ..
peer lifecycle chaincode package vocmonitoring.tar.gz \
  --path ./chaincode/dist \
  --lang node \
  --label vocmonitoring_1.0

# Install on Operator peer
export CORE_PEER_LOCALMSPID="OperatorMSP"
export CORE_PEER_ADDRESS=localhost:7051
peer lifecycle chaincode install vocmonitoring.tar.gz

# Install on Quality peer
export CORE_PEER_LOCALMSPID="QualityMSP"
export CORE_PEER_ADDRESS=localhost:8051
peer lifecycle chaincode install vocmonitoring.tar.gz

# Get package ID
peer lifecycle chaincode queryinstalled
# Note the Package ID (e.g., vocmonitoring_1.0:abc123...)

# Approve for Operator org
export CORE_PEER_LOCALMSPID="OperatorMSP"
export CORE_PEER_ADDRESS=localhost:7051
peer lifecycle chaincode approveformyorg -o localhost:7050 \
  --channelID vocchannel --name vocmonitoring --version 1.0 \
  --package-id vocmonitoring_1.0:abc123... \
  --sequence 1 --tls --cafile /path/to/orderer/tls/ca.crt

# Approve for Quality org
export CORE_PEER_LOCALMSPID="QualityMSP"
export CORE_PEER_ADDRESS=localhost:8051
peer lifecycle chaincode approveformyorg -o localhost:7050 \
  --channelID vocchannel --name vocmonitoring --version 1.0 \
  --package-id vocmonitoring_1.0:abc123... \
  --sequence 1 --tls --cafile /path/to/orderer/tls/ca.crt

# Check commit readiness
peer lifecycle chaincode checkcommitreadiness \
  --channelID vocchannel --name vocmonitoring --version 1.0 \
  --sequence 1 --tls --cafile /path/to/orderer/tls/ca.crt

# Commit chaincode
peer lifecycle chaincode commit -o localhost:7050 \
  --channelID vocchannel --name vocmonitoring --version 1.0 \
  --sequence 1 --tls --cafile /path/to/orderer/tls/ca.crt \
  --peerAddresses localhost:7051 --tlsRootCertFiles /path/to/operator/tls/ca.crt \
  --peerAddresses localhost:8051 --tlsRootCertFiles /path/to/quality/tls/ca.crt

# Initialize ledger
peer chaincode invoke -o localhost:7050 --tls --cafile /path/to/orderer/tls/ca.crt \
  -C vocchannel -n vocmonitoring \
  --peerAddresses localhost:7051 --tlsRootCertFiles /path/to/operator/tls/ca.crt \
  -c '{"function":"InitLedger","Args":[]}'
```

#### Step 5: Start MQTT Broker

```bash
cd ../../

# Start Mosquitto with TLS
docker-compose -f docker-compose-mqtt.yaml up -d

# Verify broker is running
docker logs mqtt-broker

# Test connection
mosquitto_pub -h localhost -p 8883 --cafile ./certs/ca.crt \
  -t "voc/test" -m "Hello MQTT"
```

#### Step 6: Start API Service

```bash
cd services/api

# Install dependencies
npm install

# Create .env file
cat > .env << EOF
NODE_ENV=development
PORT=3001
LOG_LEVEL=info

# Fabric configuration
FABRIC_USER=appUser
CHANNEL_NAME=vocchannel
CHAINCODE_NAME=vocmonitoring
WALLET_PATH=./wallet
LOCAL_FABRIC=true

# MQTT configuration
MQTT_BROKER_URL=mqtts://localhost:8883
MQTT_TOPIC=voc/sensors/data
ENCRYPTION_KEY_SEED=your-secure-seed-change-me

# Alert webhooks (optional)
ALERT_WEBHOOK_URL=https://hooks.slack.com/services/YOUR/WEBHOOK/URL
EOF

# Enroll application user
node src/scripts/enrollUser.js

# Start API service
npm run dev

# Or for production
npm run build
npm start
```

#### Step 7: Start React Dashboard

```bash
cd ../../web

# Install dependencies
npm install

# Create .env file
cat > .env << EOF
REACT_APP_API_URL=http://localhost:3001/api/v1
EOF

# Start development server
npm start

# Or build for production
npm run build
# Serve with nginx or serve: npx serve -s build
```

#### Step 8: Start Edge Agent (Raspberry Pi)

```bash
cd ../../edge-pi

# Install Python dependencies
pip3 install -r requirements.txt

# Create .env file
cat > .env << EOF
DEVICE_ID=pi-001
SAMPLING_HZ=1.0
FW_VERSION=1.0.0

# MQTT configuration
MQTT_BROKER=localhost
MQTT_PORT=8883
MQTT_TOPIC=voc/sensors/data
MQTT_TLS=true

# Encryption
ENCRYPTION_KEY_SEED=your-secure-seed-change-me

# Process parameters
EXPOSURE_DURATION=4
LIGHT_INTENSITY=80
LAYER_THICKNESS=50

# Calibration
CALIBRATION_FILE=calibration.json
EOF

# Create sample calibration file
cat > calibration.json << EOF
{
  "version": "v1.0.0",
  "coefficients": {
    "voc_offset": 0,
    "voc_scale": 1.0,
    "temp_offset": 0,
    "temp_scale": 1.0
  }
}
EOF

# Run edge agent
python3 src/main.py
```

### Verify Deployment

```bash
# Check all services are running
docker ps
curl http://localhost:3001/health
curl http://localhost:3000  # React dashboard

# Check Fabric network
peer channel list

# Query chaincode
peer chaincode query -C vocchannel -n vocmonitoring \
  -c '{"function":"GetRecord","Args":["record-id"]}'

# View logs
docker logs peer0.operator.example.com
docker logs api-service
tail -f logs/combined.log
```

## Production Deployment (Kubernetes)

### Prerequisites

- Kubernetes cluster (1.24+)
- Helm 3.x
- kubectl configured
- Container registry (Docker Hub, ECR, GCR)

### Step 1: Build and Push Images

```bash
# Build API service image
cd services/api
docker build -t yourregistry/voc-api:1.0.0 .
docker push yourregistry/voc-api:1.0.0

# Build React dashboard image
cd ../../web
docker build -t yourregistry/voc-dashboard:1.0.0 .
docker push yourregistry/voc-dashboard:1.0.0

# Build edge agent image (for containerized deployment)
cd ../edge-pi
docker build -t yourregistry/voc-edge:1.0.0 .
docker push yourregistry/voc-edge:1.0.0
```

### Step 2: Install Fabric Operator

```bash
# Add Fabric Operator Helm repo
helm repo add fabric-operator https://hyperledger.github.io/fabric-operator
helm repo update

# Install Fabric Operator
kubectl create namespace fabric-system
helm install fabric-operator fabric-operator/fabric-operator \
  --namespace fabric-system

# Verify installation
kubectl get pods -n fabric-system
```

### Step 3: Deploy Fabric Network

```bash
# Create namespace
kubectl create namespace voc-fabric

# Apply Fabric CRDs
kubectl apply -f k8s/fabric/fabric-ca.yaml -n voc-fabric
kubectl apply -f k8s/fabric/fabric-orderer.yaml -n voc-fabric
kubectl apply -f k8s/fabric/fabric-peer.yaml -n voc-fabric

# Wait for pods to be ready
kubectl get pods -n voc-fabric -w

# Create channel
kubectl exec -n voc-fabric peer0-operator-0 -- peer channel create ...

# Deploy chaincode
kubectl exec -n voc-fabric peer0-operator-0 -- peer lifecycle chaincode install ...
```

### Step 4: Deploy Application Services

```bash
# Create namespace
kubectl create namespace voc-app

# Create secrets
kubectl create secret generic fabric-credentials \
  --from-file=connection-profile.json \
  --from-file=wallet/ \
  -n voc-app

kubectl create secret generic mqtt-certs \
  --from-file=ca.crt \
  --from-file=client.crt \
  --from-file=client.key \
  -n voc-app

kubectl create secret generic app-secrets \
  --from-literal=ENCRYPTION_KEY_SEED=your-secure-seed \
  --from-literal=ALERT_WEBHOOK_URL=https://hooks.slack.com/... \
  -n voc-app

# Deploy MQTT broker
kubectl apply -f k8s/mqtt-broker.yaml -n voc-app

# Deploy API service
kubectl apply -f k8s/api-service.yaml -n voc-app

# Deploy dashboard
kubectl apply -f k8s/dashboard.yaml -n voc-app

# Deploy ingress
kubectl apply -f k8s/ingress.yaml -n voc-app
```

### Step 5: Configure Monitoring

```bash
# Install Prometheus Operator
helm install prometheus prometheus-community/kube-prometheus-stack \
  --namespace monitoring --create-namespace

# Apply ServiceMonitor for API
kubectl apply -f k8s/monitoring/service-monitor.yaml

# Apply alert rules
kubectl apply -f k8s/monitoring/alert-rules.yaml

# Access Grafana
kubectl port-forward -n monitoring svc/prometheus-grafana 3000:80
```

### Example Kubernetes Manifests

**API Service Deployment** (`k8s/api-service.yaml`):

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: voc-api
spec:
  replicas: 3
  selector:
    matchLabels:
      app: voc-api
  template:
    metadata:
      labels:
        app: voc-api
    spec:
      containers:
      - name: api
        image: yourregistry/voc-api:1.0.0
        ports:
        - containerPort: 3001
        env:
        - name: NODE_ENV
          value: "production"
        - name: FABRIC_USER
          value: "appUser"
        - name: CHANNEL_NAME
          value: "vocchannel"
        - name: CHAINCODE_NAME
          value: "vocmonitoring"
        - name: ENCRYPTION_KEY_SEED
          valueFrom:
            secretKeyRef:
              name: app-secrets
              key: ENCRYPTION_KEY_SEED
        volumeMounts:
        - name: fabric-creds
          mountPath: /app/fabric-config
          readOnly: true
        resources:
          requests:
            memory: "512Mi"
            cpu: "500m"
          limits:
            memory: "1Gi"
            cpu: "1000m"
        livenessProbe:
          httpGet:
            path: /health
            port: 3001
          initialDelaySeconds: 30
          periodSeconds: 10
        readinessProbe:
          httpGet:
            path: /health
            port: 3001
          initialDelaySeconds: 10
          periodSeconds: 5
      volumes:
      - name: fabric-creds
        secret:
          secretName: fabric-credentials
---
apiVersion: v1
kind: Service
metadata:
  name: voc-api
spec:
  selector:
    app: voc-api
  ports:
  - port: 3001
    targetPort: 3001
  type: ClusterIP
```

## Configuration Management

### Environment Variables

**API Service** (`.env` or ConfigMap):
```bash
NODE_ENV=production
PORT=3001
LOG_LEVEL=info
FABRIC_USER=appUser
CHANNEL_NAME=vocchannel
CHAINCODE_NAME=vocmonitoring
WALLET_PATH=/app/wallet
MQTT_BROKER_URL=mqtts://mqtt-broker:8883
MQTT_TOPIC=voc/sensors/data
ENCRYPTION_KEY_SEED=${SECRET}
ALERT_WEBHOOK_URL=${WEBHOOK_URL}
```

**Edge Agent** (`.env`):
```bash
DEVICE_ID=pi-001
SAMPLING_HZ=1.0
FW_VERSION=1.0.0
MQTT_BROKER=mqtt-broker.example.com
MQTT_PORT=8883
MQTT_TOPIC=voc/sensors/data
MQTT_TLS=true
ENCRYPTION_KEY_SEED=${SECRET}
EXPOSURE_DURATION=4
LIGHT_INTENSITY=80
LAYER_THICKNESS=50
CALIBRATION_FILE=/etc/voc/calibration.json
```

## Backup and Restore

### Backup Fabric Ledger

```bash
# Stop peer
docker stop peer0.operator.example.com

# Backup ledger database
tar -czf ledger-backup-$(date +%Y%m%d).tar.gz \
  /var/hyperledger/production/ledgersData

# Backup crypto materials
tar -czf crypto-backup-$(date +%Y%m%d).tar.gz \
  ./crypto-config

# Upload to S3
aws s3 cp ledger-backup-*.tar.gz s3://your-backup-bucket/
```

### Restore from Backup

```bash
# Download backup
aws s3 cp s3://your-backup-bucket/ledger-backup-20251025.tar.gz .

# Stop peer
docker stop peer0.operator.example.com

# Restore ledger
tar -xzf ledger-backup-20251025.tar.gz -C /var/hyperledger/production/

# Start peer
docker start peer0.operator.example.com
```

## Troubleshooting

### Common Issues

**1. Chaincode installation fails**
```bash
# Check peer logs
docker logs peer0.operator.example.com

# Verify chaincode package
peer lifecycle chaincode calculatepackageid vocmonitoring.tar.gz
```

**2. MQTT connection refused**
```bash
# Check broker logs
docker logs mqtt-broker

# Test connection
mosquitto_sub -h localhost -p 8883 --cafile ca.crt -t "voc/#" -v
```

**3. API cannot connect to Fabric**
```bash
# Verify connection profile
cat services/api/fabric-config/connection-profile.json

# Check wallet
ls services/api/wallet/appUser.id

# Test peer connectivity
docker exec peer0.operator.example.com peer channel list
```

**4. Dashboard shows no data**
```bash
# Check API health
curl http://localhost:3001/health

# Verify CORS configuration
# Check browser console for errors

# Query blockchain directly
peer chaincode query -C vocchannel -n vocmonitoring \
  -c '{"function":"ListRecords","Args":["","",""]}'
```

## Next Steps

After successful deployment:

1. Review [SECURITY.md](SECURITY.md) for hardening
2. Configure monitoring per [OPERATIONS.md](OPERATIONS.md)
3. Run benchmarks per [TESTING.md](TESTING.md)
4. Set up CI/CD pipeline (see `.github/workflows/ci.yml`)

## Support

For deployment issues:
- GitHub Issues: https://github.com/yourusername/vpp-voc-monitor/issues
- Fabric documentation: https://hyperledger-fabric.readthedocs.io/
- Community: Hyperledger Discord# Deployment Guide
