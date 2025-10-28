# Scripts

This directory contains utility scripts for the VOC monitoring system.

## Available Scripts

### `start-local.sh`
Starts the complete VOC monitoring system locally using Docker Compose.

**Prerequisites:**
- Docker and Docker Compose installed
- Hyperledger Fabric binaries (cryptogen, configtxgen) in PATH
- Ports 3000, 3001, 3002, 5432, 7050, 7051, 8051, 8883, 9091 available

**What it does:**
1. Generates Fabric crypto materials
2. Creates genesis block and channel configuration
3. Starts all services via Docker Compose
4. Sets up the Fabric network (channel, chaincode)
5. Initializes the ledger

**Usage:**
```bash
./scripts/start-local.sh
```

### `stop-local.sh`
Stops all services and cleans up resources.

**Usage:**
```bash
./scripts/stop-local.sh
```

## Service URLs

After running `start-local.sh`, the following services will be available:

- **Dashboard**: http://localhost:3000
- **API**: http://localhost:3001
- **Grafana**: http://localhost:3002 (admin/admin)
- **Prometheus**: http://localhost:9091
- **PostgreSQL**: localhost:5432 (vocuser/vocpass)
- **MQTT Broker**: localhost:1883 (no auth)

## Troubleshooting

### Common Issues

1. **Port conflicts**: Ensure all required ports are available
2. **Fabric binaries missing**: Install Hyperledger Fabric 2.5.4
3. **Docker not running**: Start Docker Desktop
4. **Permission denied**: Make scripts executable with `chmod +x *.sh`

### Viewing Logs

```bash
# View all logs
docker-compose logs -f

# View specific service logs
docker-compose logs -f api-service
docker-compose logs -f dashboard
docker-compose logs -f orderer.example.com
```

### Resetting the System

```bash
# Stop and remove all containers/volumes
docker-compose down -v

# Remove generated crypto materials
rm -rf fabric/network/crypto-config
rm -f fabric/network/*.block
rm -f fabric/network/*.tx

# Restart
./scripts/start-local.sh
```

## Development

For development, you can run individual services:

```bash
# API service only
cd services/api
npm install
npm run dev

# Web dashboard only
cd web
npm install
npm start
```
