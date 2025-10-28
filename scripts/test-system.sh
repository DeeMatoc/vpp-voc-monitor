#!/bin/bash

# Test script for VOC Monitoring System
set -e

echo "Testing VOC Monitoring System..."

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

print_status() {
    echo -e "${GREEN}[TEST]${NC} $1"
}

print_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

print_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

# Test API health
print_status "Testing API health endpoint..."
if curl -f http://localhost:3001/health > /dev/null 2>&1; then
    print_status "✓ API service is healthy"
else
    print_error "✗ API service is not responding"
    exit 1
fi

# Test API metrics
print_status "Testing API metrics endpoint..."
if curl -f http://localhost:3001/metrics > /dev/null 2>&1; then
    print_status "✓ API metrics endpoint is working"
else
    print_warning "⚠ API metrics endpoint not responding"
fi

# Test web dashboard
print_status "Testing web dashboard..."
if curl -f http://localhost:3000 > /dev/null 2>&1; then
    print_status "✓ Web dashboard is accessible"
else
    print_error "✗ Web dashboard is not accessible"
    exit 1
fi

# Test Prometheus
print_status "Testing Prometheus..."
if curl -f http://localhost:9091 > /dev/null 2>&1; then
    print_status "✓ Prometheus is accessible"
else
    print_warning "⚠ Prometheus is not accessible"
fi

# Test Grafana
print_status "Testing Grafana..."
if curl -f http://localhost:3002 > /dev/null 2>&1; then
    print_status "✓ Grafana is accessible"
else
    print_warning "⚠ Grafana is not accessible"
fi

# Test MQTT broker
print_status "Testing MQTT broker..."
if nc -z localhost 1883 2>/dev/null; then
    print_status "✓ MQTT broker is accessible"
else
    print_warning "⚠ MQTT broker is not accessible"
fi

# Test PostgreSQL
print_status "Testing PostgreSQL..."
if nc -z localhost 5432 2>/dev/null; then
    print_status "✓ PostgreSQL is accessible"
else
    print_warning "⚠ PostgreSQL is not accessible"
fi

# Test Fabric network
print_status "Testing Fabric network..."
if docker exec cli peer channel list > /dev/null 2>&1; then
    print_status "✓ Fabric network is operational"
else
    print_warning "⚠ Fabric network may not be fully operational"
fi

# Test data ingestion
print_status "Testing data ingestion..."
TEST_RECORD='{
  "recordId": "test-'$(date +%s)'",
  "deviceId": "test-device",
  "timestamp": "'$(date -u +%Y-%m-%dT%H:%M:%SZ)'",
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
    "calibrationHash_sha256": "abcd1234567890abcdef1234567890abcdef1234567890abcdef1234567890"
  },
  "edge": {
    "payloadHash_sha256": "abcd1234567890abcdef1234567890abcdef1234567890abcdef1234567890",
    "encryption": "AES-256",
    "fwVersion": "1.0.0"
  }
}'

if echo "$TEST_RECORD" | curl -X POST http://localhost:3001/api/v1/ingest \
  -H "Content-Type: application/json" \
  -d @- > /dev/null 2>&1; then
    print_status "✓ Data ingestion is working"
else
    print_warning "⚠ Data ingestion test failed"
fi

# Test data retrieval
print_status "Testing data retrieval..."
if curl -f http://localhost:3001/api/v1/records > /dev/null 2>&1; then
    print_status "✓ Data retrieval is working"
else
    print_warning "⚠ Data retrieval test failed"
fi

print_status "System test completed!"
echo ""
echo "Services status:"
echo "  Dashboard: http://localhost:3000"
echo "  API: http://localhost:3001"
echo "  Grafana: http://localhost:3002 (admin/admin)"
echo "  Prometheus: http://localhost:9091"
echo ""
echo "To view logs: docker-compose logs -f [service-name]"
echo "To stop: ./scripts/stop-local.sh"
