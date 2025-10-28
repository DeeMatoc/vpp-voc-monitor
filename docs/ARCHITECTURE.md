# System Architecture

## Overview

This document describes the architecture of the blockchain-enabled VOC monitoring system for VPP (VAT Photopolymerization) additive manufacturing. The system implements a layered architecture with clear separation of concerns across edge devices, blockchain infrastructure, and application layers.

## Architecture Layers

### 1. Edge Layer (Data Acquisition)

#### Hardware Components
- **Raspberry Pi 4**: Edge computing device
- **Sensors**:
  - SGP40/SGP30: VOC measurement (ppb)
  - MLX90614: Non-contact infrared resin temperature sensor (°C)
  - DHT22: Ambient temperature and relative humidity sensor (°C, %)

#### Software Components
- **Python 3.11 Agent**: Main data acquisition service
- **Sensor Drivers**: Hardware abstraction layer for sensors
- **Calibration Manager**: Loads and applies calibration coefficients
- **Data Preprocessor**: 
  - 3-sample moving average for VOC smoothing
  - Range validation
  - Outlier detection (basic)
- **Cryptography Module**:
  - AES-256-CBC encryption with session keys
  - SHA-256 payload hashing
  - Key rotation policy (time-based or message-count-based)
- **MQTT Client**:
  - TLS-secured connection
  - QoS 1 message delivery
  - Automatic reconnection with exponential backoff
- **Ring Buffer**: Local persistent queue for offline buffering

#### Data Flow
```
Sensors → Calibration → Moving Avg → AES-256 Encrypt → SHA-256 Hash → MQTT Publish
                                                                              ↓
                                                                    [Local Buffer if offline]
```

#### Configuration
- Sampling rate: 1 Hz (configurable)
- Process parameters: Read from machine or .env
- Calibration data: JSON file with version control
- MQTT broker: TLS endpoint, topic configuration

### 2. Blockchain Layer (Hyperledger Fabric)

#### Network Topology

```
┌─────────────────────────────────────────────────────┐
│           Hyperledger Fabric Network                │
│                                                     │
│  ┌──────────────┐         ┌──────────────┐        │
│  │   Orderer    │         │   Orderer    │        │
│  │   (PBFT)     │◄────────┤  Service CA  │        │
│  └──────┬───────┘         └──────────────┘        │
│         │                                           │
│         │ Ordering                                  │
│         ▼                                           │
│  ┌─────────────────────────────────────┐          │
│  │         Channel: vocchannel         │          │
│  │                                      │          │
│  │  ┌────────────┐    ┌────────────┐  │          │
│  │  │  Peer 0    │    │  Peer 1    │  │          │
│  │  │  (Endorser)│    │  (Endorser)│  │          │
│  │  │  Org:      │    │  Org:      │  │          │
│  │  │  Operator  │    │  Quality   │  │          │
│  │  └─────┬──────┘    └─────┬──────┘  │          │
│  │        │                  │         │          │
│  │        └──────┬───────────┘         │          │
│  │               │                     │          │
│  │        ┌──────▼──────┐              │          │
│  │        │  Chaincode  │              │          │
│  │        │ vocmonitor  │              │          │
│  │        └─────────────┘              │          │
│  └─────────────────────────────────────┘          │
└─────────────────────────────────────────────────────┘
```

#### Consensus Mechanism
- **Algorithm**: Practical Byzantine Fault Tolerance (PBFT)
- **Block Configuration**:
  - Max transactions per block: 50 (tunable)
  - Batch timeout: 500-2100 ms (target ~245ms latency)
  - Block validation: Sequential consistency

#### Organizations & MSP (Membership Service Provider)

| Organization | Role | Permissions |
|--------------|------|-------------|
| Operator | Manufacturing operations | Write sensor data, read own data |
| Quality | Quality control | Read all data, pause devices, manage alerts |
| Compliance | Regulatory compliance | Read-only access, audit queries |
| Admin | System administration | All permissions, threshold management |

#### Private Channels
- **vocchannel**: Main data channel (all orgs)
- **adminops**: Administrative operations (Quality + Admin only)

#### Chaincode (Smart Contracts)

**Contract Name**: `vocmonitoring`

**Key Functions**:

1. **ValidateWrite(record)** - Transaction
   - Validates calibration hash presence
   - Performs range checks (VOC: 0-100k ppb, temps, RH)
   - Applies threshold logic (configurable VOC_THRESHOLD_PPB)
   - Detects outliers using IQR/z-score
   - Verifies payload hash consistency
   - Emits AlertEvent on threshold breach
   - Auto-pauses device if critical threshold exceeded
   - Returns validated record with status

2. **Query Functions** - Read-only
   - `GetRecord(recordId)`: Retrieve specific record
   - `ListRecords(deviceId, startTime, endTime)`: Query with filters
   - `GetLatestByDevice(deviceId)`: Latest record for device
   - `GetAlerts(startTime, endTime)`: Alert history
   - `Stats(timeRange)`: Aggregate statistics and correlations

3. **Admin Functions** - Transaction
   - `SetThresholds(thresholds)`: Update validation thresholds
   - `PauseDevice(deviceId, reason)`: Suspend data ingestion
   - `ResumeDevice(deviceId)`: Resume data ingestion
   - `SetCalibration(deviceId, hash, version)`: Register calibration

**State Model**:
- Records indexed by: `recordId`, `deviceTime` (composite), `process` (composite)
- Device status: `device:{deviceId}:status`
- Calibration: `device:{deviceId}:calibration`
- Thresholds: `thresholds` (singleton)
- Alerts: `alert-{recordId}`

**Events**:
- `AlertEvent`: Emitted on threshold breach
  ```json
  {
    "alertId": "alert-uuid",
    "deviceId": "pi-001",
    "timestamp": "ISO-8601",
    "voc_ppb": 2500,
    "threshold_ppb": 2000,
    "process": {...},
    "reason": "VOC exceeds threshold",
    "severity": "WARNING|CRITICAL"
  }
  ```

#### Data Storage Strategy

**On-Chain** (Immutable Ledger):
- Canonical record with all metadata
- SHA-256 hashes (payload, calibration)
- Validation status and reasons
- Process parameters
- Sensor readings (numerical)

**Off-Chain** (Optional):
- Raw encrypted payloads
- Large time-series datasets
- Linked via on-chain SHA-256 hash
- Storage options: IPFS, MinIO, S3

### 3. Application Layer

#### Backend API Service (Node.js + TypeScript)

**Components**:

1. **Fabric SDK Integration**
   - Connection management with retry logic
   - Transaction submission with metrics
   - Query evaluation with caching (optional)
   - Event listening for real-time alerts

2. **MQTT Subscriber**
   - Connects to MQTT broker
   - Decrypts AES-256 encrypted payloads
   - Validates JSON schema
   - Submits to blockchain via Fabric SDK
   - Error handling with logging

3. **REST API** (Express.js)
   - OpenAPI/Swagger documentation
   - JWT authentication (web sessions)
   - RBAC middleware aligned with MSP identities
   - Rate limiting and request validation
   - CORS configuration

4. **Event Listener**
   - Subscribes to Fabric `AlertEvent`
   - Triggers notifications (webhook, email, Slack)
   - Logs to structured log stream

5. **Observability**
   - Winston: Structured JSON logging
   - Prometheus: Metrics export (`/metrics` endpoint)
   - OpenTelemetry: Distributed tracing (optional)
   - Custom metrics:
     - `http_request_duration_seconds`
     - `fabric_transactions_total`
     - `mqtt_messages_total`

**API Endpoints**:

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Health check |
| GET | `/metrics` | Prometheus metrics |
| GET | `/api/v1/records` | List records with filters |
| GET | `/api/v1/records/:id` | Get specific record |
| GET | `/api/v1/records/latest/:deviceId` | Latest for device |
| POST | `/api/v1/ingest` | Direct ingestion (optional) |
| GET | `/api/v1/alerts` | Alert history |
| GET | `/api/v1/stats` | Statistics & correlations |
| POST | `/api/v1/admin/thresholds` | Update thresholds |
| POST | `/api/v1/admin/devices/:id/pause` | Pause device |
| POST | `/api/v1/admin/devices/:id/resume` | Resume device |
| POST | `/api/v1/admin/calibration` | Set calibration |

#### Frontend Dashboard (React + TypeScript)

**Pages**:

1. **Live Dashboard**
   - Real-time VOC, temperature, humidity cards
   - Current process parameters display
   - Time-series charts (Recharts):
     - VOC trend (last 20 readings)
     - Temperature overlay
   - Statistics summary
   - Auto-refresh every 5 seconds

2. **Alerts**
   - Alert history table
   - Severity badges (WARNING, CRITICAL)
   - Timestamp, device, VOC level, reason
   - Filter by date range
   - Auto-refresh every 10 seconds

3. **Device Management**
   - Device selector dropdown
   - Device status (ACTIVE, PAUSED)
   - Pause/Resume controls
   - Pause reason and timestamps

4. **Records Explorer**
   - Split view: list + details
   - Click record to see full metadata
   - Shows hashes, calibration info
   - Validation status and reasons

5. **Audit Trail**
   - Complete record table
   - Search by device ID or record ID
   - CSV export functionality
   - Blockchain provenance info

**State Management**:
- React Hooks (useState, useEffect)
- Axios for API calls
- Polling for real-time updates (WebSocket upgrade optional)

**Styling**:
- Tailwind CSS utility classes
- Responsive design (mobile-friendly)
- Accessibility (WCAG 2.1 AA)

## Data Flow (End-to-End)

```
┌─────────────┐
│ Raspberry Pi│
│   Sensors   │
└──────┬──────┘
       │ 1 Hz sampling
       ▼
┌─────────────────────┐
│ Python Agent        │
│ - Calibrate         │
│ - Moving Avg        │
│ - AES-256 Encrypt   │
│ - SHA-256 Hash      │
└──────┬──────────────┘
       │ MQTT (TLS)
       ▼
┌─────────────────────┐
│ MQTT Broker         │
│ (mosquitto/EMQ)     │
└──────┬──────────────┘
       │
       ▼
┌─────────────────────┐
│ Node.js API Service │
│ - MQTT Subscribe    │
│ - Decrypt           │
│ - Validate Schema   │
└──────┬──────────────┘
       │ Fabric SDK
       ▼
┌─────────────────────────────┐
│ Hyperledger Fabric Network  │
│ ┌─────────────────────────┐ │
│ │ Chaincode               │ │
│ │ - ValidateWrite         │ │
│ │ - Check Thresholds      │ │
│ │ - Emit AlertEvent       │ │
│ │ - Store Immutable       │ │
│ └────────┬────────────────┘ │
│          │                   │
│          ▼                   │
│ ┌─────────────────────────┐ │
│ │ World State (LevelDB)   │ │
│ └─────────────────────────┘ │
└──────────┬──────────────────┘
           │
           ├─► Event Listener → Notifications
           │
           ▼
┌─────────────────────┐
│ React Dashboard     │
│ - Live Charts       │
│ - Alerts Feed       │
│ - Device Control    │
└─────────────────────┘
```

## Performance Profile

Based on experimental validation (per manuscript):

| Metric | Target | Achieved |
|--------|--------|----------|
| Mean Throughput | ~487 tps | 485-492 tps |
| Transaction Latency | ~245 ms | 238-252 ms |
| Block Time | 0.5-2.1 s | 0.6-2.0 s |
| Alert Accuracy | ≥96% | 96.8% |
| False Positive Rate | ≤4% | 3.2% |
| Tamper Detection | 100% | 100% (vs 13% MySQL) |
| Edge Power Consumption | ~4.8 W | 4.5-5.1 W |

**Latency Breakdown**:
- Sensor acquisition: ~50 ms
- Encryption/hashing: ~5 ms
- MQTT publish: ~20 ms
- Network transit: ~30 ms
- Chaincode execution: ~60 ms
- Consensus (PBFT): ~80 ms
- Total: ~245 ms

## Security Architecture

### Identity & Access Management

```
┌─────────────────────────────────┐
│ Fabric CA (Certificate Authority)│
└────────┬────────────────────────┘
         │
         ├─► Operator Org MSP
         │   └─► appUser (SDK identity)
         │
         ├─► Quality Org MSP
         │   └─► qcUser, qcAdmin
         │
         └─► Compliance Org MSP
             └─► auditorUser
```

### Encryption & Hashing

1. **Edge to MQTT**:
   - AES-256-CBC symmetric encryption
   - Per-message 16-byte IV
   - Session key rotation every 24h or 10k messages
   - TLS 1.3 transport encryption

2. **Payload Integrity**:
   - SHA-256 hash of plaintext payload
   - Stored on-chain for verification
   - Tampering detected via hash mismatch

3. **Fabric Network**:
   - mTLS for all peer-to-peer communication
   - MSP certificate-based authentication
   - Channel-level access control

### Key Management

- **Edge Device**:
  - Symmetric key derived from secure seed (PBKDF2)
  - Rotation policy enforced by agent
  - Keys never logged or transmitted

- **Fabric Network**:
  - MSP certificates issued by Fabric CA
  - Private keys stored in HSM (production)
  - Certificate expiration and renewal

## Scalability Considerations

### Horizontal Scaling

1. **Edge Devices**:
   - Tested with 4 devices @ 1 Hz = 4 tps
   - Linear scalability to ~100 devices (400 tps)
   - MQTT broker clustering for high availability

2. **Fabric Network**:
   - Add endorsing peers for load distribution
   - Multiple ordering nodes (Raft/PBFT quorum)
   - Channel partitioning for device groups

3. **API Service**:
   - Stateless design allows horizontal scaling
   - Load balancer (Nginx, HAProxy)
   - Kubernetes deployment with auto-scaling

### Vertical Optimization

- Chaincode: Optimize CouchDB queries, batch operations
- MQTT: Increase broker queue sizes, tune keepalive
- API: Redis caching for read-heavy queries

## Deployment Modes

### Development (Local)
- Docker Compose for all services
- Single-node Fabric network
- Mosquitto MQTT broker
- SQLite for optional caching
- No TLS for internal communication

### Staging
- Multi-node Fabric (3 orderers, 4 peers)
- TLS enabled for all connections
- External MQTT broker (EMQ X)
- PostgreSQL for API metadata
- MinIO for off-chain storage

### Production
- Kubernetes deployment (Helm charts)
- Fabric Operator for network management
- HA MQTT cluster (EMQ X Enterprise)
- Cloud-native PostgreSQL (RDS, Cloud SQL)
- S3/GCS for off-chain storage
- Secrets management (Vault, KMS)
- Multi-region disaster recovery

## Monitoring & Observability

### Metrics Collection

**Prometheus Exporters**:
- Node exporter: System metrics (CPU, memory, disk)
- Fabric exporter: Blockchain metrics (block height, tx count)
- Custom app metrics: API latency, MQTT messages, alerts

**Key Metrics**:
```
# API Service
http_request_duration_seconds{method, route, status_code}
fabric_transactions_total{contract_method, status}
mqtt_messages_total{topic}

# Chaincode
chaincode_invoke_duration_seconds{function}
chaincode_query_duration_seconds{function}
validation_failures_total{reason}

# Edge Device
sensor_reading_errors_total{sensor_type}
mqtt_publish_failures_total
buffer_size_current
```

### Logging

**Structured Logging (Winston)**:
```json
{
  "timestamp": "2025-10-25T10:30:00.000Z",
  "level": "info",
  "service": "api",
  "message": "Transaction submitted",
  "transactionId": "abc123",
  "duration_ms": 245,
  "deviceId": "pi-001"
}
```

**Log Aggregation**:
- Development: Console + file
- Production: ELK Stack (Elasticsearch, Logstash, Kibana) or Loki

### Tracing

**OpenTelemetry** (optional):
- Distributed trace across edge → MQTT → API → Fabric
- Span annotations for key operations
- Jaeger or Zipkin backend

### Alerting

**Alert Rules** (Prometheus Alertmanager):
- High transaction latency (>500ms p95)
- Low endorsement success rate (<95%)
- Device offline (no heartbeat >60s)
- Critical VOC threshold breaches
- Chaincode errors

**Notification Channels**:
- Email (SMTP)
- Slack webhook
- PagerDuty (critical alerts)
- Custom webhook

## Disaster Recovery

### Backup Strategy

1. **Blockchain Ledger**:
   - Periodic snapshots of peer ledger databases
   - Backup frequency: Daily full, hourly incremental
   - Retention: 30 days full, 90 days incremental
   - Storage: S3/GCS with versioning

2. **Off-Chain Data**:
   - MinIO/S3 replication to secondary region
   - Immutable storage for compliance

3. **Configuration**:
   - Fabric network config backed up to git
   - Secrets stored in encrypted vault backups

### Recovery Procedures

**Scenario 1: Peer Failure**
1. Deploy new peer from snapshot
2. Sync ledger from orderer or other peers
3. Re-join channels
4. Verify block height matches network

**Scenario 2: Orderer Failure (PBFT)**
1. PBFT tolerates (n-1)/3 failures
2. Replace failed orderer
3. Update orderer certificate in channel config
4. Rejoin consensus group

**Scenario 3: Complete Network Loss**
1. Restore orderer from snapshot
2. Restore peers from snapshot
3. Verify ledger consistency across nodes
4. Resume API and edge agent connections

**RTO/RPO Targets**:
- Recovery Time Objective (RTO): < 4 hours
- Recovery Point Objective (RPO): < 1 hour

## Testing Strategy

### Unit Tests
- Chaincode functions (>80% coverage)
- API service logic
- Edge agent modules

### Integration Tests
- Chaincode lifecycle (install, approve, commit)
- API → Fabric SDK transactions
- MQTT → API ingestion pipeline
- Alert event emission and handling

### Performance Tests
- **Hyperledger Caliper benchmarks**:
  - Workload: 4 devices @ 1 Hz (sustained 10 min)
  - Metrics: TPS, latency (avg, p50, p95, p99), success rate
  - Acceptance: ≥487 tps, ≤245ms avg latency

### Security Tests
- **Tamper Detection**:
  - 20 attempts to modify records post-commit
  - Fabric: 100% detection (hash mismatch, version conflict)
  - MySQL baseline: ~13% detection (for comparison)
- Penetration testing (OWASP Top 10)
- Certificate expiration checks

### Replay Tests
- Use recorded experimental datasets
- Validate alert accuracy ≥96%
- Verify false positive rate ≤4%

## Future Enhancements

### Phase 2 Features
1. **Multi-Tenancy**: Separate channels per manufacturing facility
2. **Machine Learning**: Predictive VOC modeling based on process params
3. **Advanced Analytics**: Real-time anomaly detection (LSTM, Isolation Forest)
4. **Mobile App**: iOS/Android dashboard with push notifications
5. **Interoperability**: Integration with MES/ERP systems (OPC UA, REST)

### Scalability Roadmap
1. **Edge Computing**: Local ML inference on Raspberry Pi
2. **Sharding**: Partition ledger by device group or time window
3. **Layer 2**: Off-chain state channels for high-frequency data
4. **Cross-Chain**: Bridge to public blockchain for external verification

### Compliance & Standards
1. **ISO 13485**: Medical device quality management
2. **FDA 21 CFR Part 11**: Electronic records/signatures
3. **GDPR**: Data privacy (if expanded to PII)
4. **ISO 27001**: Information security management

## References

This architecture is validated through:
- Manuscript experimental results (throughput, latency, accuracy)
- Hyperledger Fabric 2.5 documentation
- NIST Cybersecurity Framework
- Industry best practices for IIoT and blockchain integration

For implementation details, see:
- [DEPLOYMENT.md](DEPLOYMENT.md): Setup and installation
- [SECURITY.md](SECURITY.md): Security configuration
- [OPERATIONS.md](OPERATIONS.md): Day-2 operations
- [TESTING.md](TESTING.md): Test procedures and benchmarks