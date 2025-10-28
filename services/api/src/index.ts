// API// services/api/src/index.ts
import express, { Express, Request, Response, NextFunction } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { Gateway, Contract, Network } from 'fabric-network';
import mqtt from 'mqtt';
import winston from 'winston';
import prometheus from 'prom-client';
import { createHash, createDecipheriv } from 'crypto';
import * as grpc from '@grpc/grpc-js';

// Configure Winston logger
const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: 'logs/error.log', level: 'error' }),
    new winston.transports.File({ filename: 'logs/combined.log' })
  ]
});

// Prometheus metrics
const register = new prometheus.Register();
prometheus.collectDefaultMetrics({ register });

const httpRequestDuration = new prometheus.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
});

const fabricTxCounter = new prometheus.Counter({
  name: 'fabric_transactions_total',
  help: 'Total number of Fabric transactions',
  labelNames: ['contract_method', 'status'],
  registers: [register]
});

const mqttMessagesCounter = new prometheus.Counter({
  name: 'mqtt_messages_total',
  help: 'Total MQTT messages received',
  labelNames: ['topic'],
  registers: [register]
});

// Types
interface VOCRecord {
  recordId: string;
  deviceId: string;
  timestamp: string;
  process: ProcessParams;
  sensors: SensorData;
  calibration: CalibrationInfo;
  edge: EdgeInfo;
  validation?: ValidationResult;
}

interface ProcessParams {
  exposureDuration_s: number;
  lightIntensity_pct: number;
  layerThickness_um: number;
}

interface SensorData {
  voc_ppb: number;
  resinTemp_C: number;
  ambientTemp_C: number;
  ambientRH_pct: number;
}

interface CalibrationInfo {
  sensorType: string;
  calibrationVersion: string;
  calibrationHash_sha256: string;
}

interface EdgeInfo {
  payloadHash_sha256: string;
  encryption: string;
  fwVersion: string;
}

interface ValidationResult {
  status: 'VALID' | 'REJECTED' | 'PAUSED';
  reasons: string[];
  alertRaised: boolean;
}

interface MQTTEnvelope {
  deviceId: string;
  iv: string;
  ciphertext: string;
  timestamp: string;
}

// Fabric Connection Manager
class FabricConnectionManager {
  private gateway: Gateway | null = null;
  private network: Network | null = null;
  private contract: Contract | null = null;

  async connect(): Promise<void> {
    try {
      this.gateway = new Gateway();
      
      const connectionProfile = require('../../../fabric/network/connection-profile.json');
      const walletPath = process.env.WALLET_PATH || './wallet';
      const { Wallets } = require('fabric-network');
      const wallet = await Wallets.newFileSystemWallet(walletPath);

      const identity = process.env.FABRIC_USER || 'appUser';
      
      await this.gateway.connect(connectionProfile, {
        wallet,
        identity,
        discovery: { enabled: true, asLocalhost: Boolean(process.env.LOCAL_FABRIC) }
      });

      this.network = await this.gateway.getNetwork(process.env.CHANNEL_NAME || 'vocchannel');
      this.contract = this.network.getContract(process.env.CHAINCODE_NAME || 'vocmonitoring');

      logger.info('Connected to Fabric network');
    } catch (error) {
      logger.error('Failed to connect to Fabric:', error);
      throw error;
    }
  }

  async submitTransaction(method: string, ...args: string[]): Promise<string> {
    if (!this.contract) throw new Error('Not connected to Fabric');
    
    const startTime = Date.now();
    try {
      const result = await this.contract.submitTransaction(method, ...args);
      const duration = Date.now() - startTime;
      
      fabricTxCounter.inc({ contract_method: method, status: 'success' });
      logger.info(`Transaction ${method} completed in ${duration}ms`);
      
      return result.toString();
    } catch (error) {
      fabricTxCounter.inc({ contract_method: method, status: 'error' });
      logger.error(`Transaction ${method} failed:`, error);
      throw error;
    }
  }

  async evaluateTransaction(method: string, ...args: string[]): Promise<string> {
    if (!this.contract) throw new Error('Not connected to Fabric');
    
    try {
      const result = await this.contract.evaluateTransaction(method, ...args);
      return result.toString();
    } catch (error) {
      logger.error(`Query ${method} failed:`, error);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.gateway) {
      await this.gateway.disconnect();
      logger.info('Disconnected from Fabric network');
    }
  }

  getContract(): Contract {
    if (!this.contract) throw new Error('Not connected to Fabric');
    return this.contract;
  }
}

// MQTT Ingestion Service
class MQTTIngestionService {
  private client: mqtt.MqttClient;
  private fabricManager: FabricConnectionManager;
  private encryptionKey: Buffer;

  constructor(fabricManager: FabricConnectionManager) {
    this.fabricManager = fabricManager;
    
    // Get encryption key (same as edge device)
    const keySeed = process.env.ENCRYPTION_KEY_SEED || 'default-seed-change-me';
    this.encryptionKey = createHash('sha256').update(keySeed).digest();

    const brokerUrl = process.env.MQTT_BROKER_URL || 'mqtts://localhost:8883';
    this.client = mqtt.connect(brokerUrl, {
      clientId: `api-service-${Date.now()}`,
      clean: true,
      rejectUnauthorized: process.env.NODE_ENV === 'production'
    });

    this.client.on('connect', () => {
      logger.info('Connected to MQTT broker');
      const topic = process.env.MQTT_TOPIC || 'voc/sensors/data';
      this.client.subscribe(topic, (err) => {
        if (err) {
          logger.error('MQTT subscription failed:', err);
        } else {
          logger.info(`Subscribed to topic: ${topic}`);
        }
      });
    });

    this.client.on('message', (topic, message) => {
      this.handleMessage(topic, message).catch(err => {
        logger.error('Message handling error:', err);
      });
    });

    this.client.on('error', (error) => {
      logger.error('MQTT error:', error);
    });
  }

  private async handleMessage(topic: string, message: Buffer): Promise<void> {
    mqttMessagesCounter.inc({ topic });
    
    try {
      const envelope: MQTTEnvelope = JSON.parse(message.toString());
      
      // Decrypt payload
      const record = this.decryptRecord(envelope);
      
      // Validate schema
      this.validateSchema(record);
      
      // Submit to blockchain
      const result = await this.fabricManager.submitTransaction(
        'ValidateWrite',
        JSON.stringify(record)
      );
      
      const validatedRecord: VOCRecord = JSON.parse(result);
      
      if (validatedRecord.validation?.status === 'REJECTED') {
        logger.warn(`Record rejected: ${validatedRecord.validation.reasons.join(', ')}`);
      } else if (validatedRecord.validation?.alertRaised) {
        logger.warn(`Alert raised for device ${validatedRecord.deviceId}`);
        // Alert notifications handled by event listener
      }
      
    } catch (error) {
      logger.error('Failed to process MQTT message:', error);
    }
  }

  private decryptRecord(envelope: MQTTEnvelope): VOCRecord {
    const iv = Buffer.from(envelope.iv, 'hex');
    const ciphertext = Buffer.from(envelope.ciphertext, 'hex');
    
    const decipher = createDecipheriv('aes-256-cbc', this.encryptionKey, iv);
    let decrypted = decipher.update(ciphertext);
    decrypted = Buffer.concat([decrypted, decipher.final()]);
    
    // Remove PKCS7 padding
    const paddingLength = decrypted[decrypted.length - 1];
    const plaintext = decrypted.slice(0, decrypted.length - paddingLength).toString();
    
    return JSON.parse(plaintext);
  }

  private validateSchema(record: VOCRecord): void {
    if (!record.recordId || !record.deviceId || !record.timestamp) {
      throw new Error('Missing required fields');
    }
    if (!record.sensors || typeof record.sensors.voc_ppb !== 'number') {
      throw new Error('Invalid sensor data');
    }
  }

  disconnect(): void {
    this.client.end();
  }
}

// Event Listener Service
class EventListenerService {
  private fabricManager: FabricConnectionManager;

  constructor(fabricManager: FabricConnectionManager) {
    this.fabricManager = fabricManager;
  }

  async startListening(): Promise<void> {
    const contract = this.fabricManager.getContract();
    
    await contract.addContractListener('AlertEvent', 'alert-listener', async (event) => {
      try {
        const payload = event.payload.toString();
        const alertEvent = JSON.parse(payload);
        
        logger.warn('Alert event received:', alertEvent);
        
        // Send notifications (email, Slack, webhook)
        await this.sendNotifications(alertEvent);
        
      } catch (error) {
        logger.error('Failed to process alert event:', error);
      }
    });

    logger.info('Event listener started');
  }

  private async sendNotifications(alertEvent: any): Promise<void> {
    // Webhook notification
    if (process.env.ALERT_WEBHOOK_URL) {
      try {
        const fetch = (await import('node-fetch')).default;
        await fetch(process.env.ALERT_WEBHOOK_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(alertEvent)
        });
        logger.info('Webhook notification sent');
      } catch (error) {
        logger.error('Webhook notification failed:', error);
      }
    }

    // Email notification (implement with nodemailer if needed)
    // Slack notification (implement with webhook if needed)
  }
}

// Express API
class APIServer {
  private app: Express;
  private fabricManager: FabricConnectionManager;
  private mqttService: MQTTIngestionService;
  private eventService: EventListenerService;

  constructor() {
    this.app = express();
    this.fabricManager = new FabricConnectionManager();
    this.mqttService = new MQTTIngestionService(this.fabricManager);
    this.eventService = new EventListenerService(this.fabricManager);
    
    this.setupMiddleware();
    this.setupRoutes();
  }

  private setupMiddleware(): void {
    this.app.use(helmet());
    this.app.use(cors());
    this.app.use(express.json());
    this.app.use(morgan('combined', {
      stream: { write: (message) => logger.info(message.trim()) }
    }));

    // Request duration tracking
    this.app.use((req: Request, res: Response, next: NextFunction) => {
      const start = Date.now();
      res.on('finish', () => {
        const duration = (Date.now() - start) / 1000;
        httpRequestDuration.observe(
          { method: req.method, route: req.route?.path || req.path, status_code: res.statusCode },
          duration
        );
      });
      next();
    });
  }

  private setupRoutes(): void {
    // Health check
    this.app.get('/health', (req: Request, res: Response) => {
      res.json({ status: 'healthy', timestamp: new Date().toISOString() });
    });

    // Metrics endpoint
    this.app.get('/metrics', async (req: Request, res: Response) => {
      res.set('Content-Type', register.contentType);
      res.end(await register.metrics());
    });

    // API v1 routes
    const router = express.Router();

    // Records endpoints
    router.get('/records', this.getRecords.bind(this));
    router.get('/records/:id', this.getRecord.bind(this));
    router.get('/records/latest/:deviceId', this.getLatestRecord.bind(this));
    router.post('/ingest', this.directIngest.bind(this));

    // Alerts endpoints
    router.get('/alerts', this.getAlerts.bind(this));
    router.get('/alerts/:id', this.getAlert.bind(this));

    // Analytics endpoints
    router.get('/stats', this.getStats.bind(this));

    // Admin endpoints (add auth middleware in production)
    router.post('/admin/thresholds', this.setThresholds.bind(this));
    router.post('/admin/devices/:deviceId/pause', this.pauseDevice.bind(this));
    router.post('/admin/devices/:deviceId/resume', this.resumeDevice.bind(this));
    router.post('/admin/calibration', this.setCalibration.bind(this));
    router.get('/admin/devices/:deviceId/status', this.getDeviceStatus.bind(this));

    this.app.use('/api/v1', router);

    // Error handler
    this.app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
      logger.error('API error:', err);
      res.status(500).json({ error: 'Internal server error', message: err.message });
    });
  }

  // Route handlers
  private async getRecords(req: Request, res: Response): Promise<void> {
    try {
      const { deviceId, startTime, endTime } = req.query;
      const result = await this.fabricManager.evaluateTransaction(
        'ListRecords',
        deviceId as string || '',
        startTime as string || '',
        endTime as string || ''
      );
      res.json(JSON.parse(result));
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch records' });
    }
  }

  private async getRecord(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const result = await this.fabricManager.evaluateTransaction('GetRecord', id);
      res.json(JSON.parse(result));
    } catch (error) {
      res.status(404).json({ error: 'Record not found' });
    }
  }

  private async getLatestRecord(req: Request, res: Response): Promise<void> {
    try {
      const { deviceId } = req.params;
      const result = await this.fabricManager.evaluateTransaction('GetLatestByDevice', deviceId);
      res.json(JSON.parse(result));
    } catch (error) {
      res.status(404).json({ error: 'No records found for device' });
    }
  }

  private async directIngest(req: Request, res: Response): Promise<void> {
    try {
      const record: VOCRecord = req.body;
      const result = await this.fabricManager.submitTransaction(
        'ValidateWrite',
        JSON.stringify(record)
      );
      res.json(JSON.parse(result));
    } catch (error) {
      res.status(400).json({ error: 'Ingestion failed' });
    }
  }

  private async getAlerts(req: Request, res: Response): Promise<void> {
    try {
      const { startTime, endTime } = req.query;
      const result = await this.fabricManager.evaluateTransaction(
        'GetAlerts',
        startTime as string || '',
        endTime as string || ''
      );
      res.json(JSON.parse(result));
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch alerts' });
    }
  }

  private async getAlert(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const result = await this.fabricManager.evaluateTransaction('GetRecord', id);
      res.json(JSON.parse(result));
    } catch (error) {
      res.status(404).json({ error: 'Alert not found' });
    }
  }

  private async getStats(req: Request, res: Response): Promise<void> {
    try {
      const { deviceId, startTime, endTime } = req.query;
      const result = await this.fabricManager.evaluateTransaction(
        'Stats',
        deviceId as string || '',
        startTime as string || '',
        endTime as string || ''
      );
      res.json(JSON.parse(result));
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch statistics' });
    }
  }

  private async setThresholds(req: Request, res: Response): Promise<void> {
    try {
      const thresholds = req.body;
      await this.fabricManager.submitTransaction('SetThresholds', JSON.stringify(thresholds));
      res.json({ success: true, message: 'Thresholds updated' });
    } catch (error) {
      res.status(400).json({ error: 'Failed to update thresholds' });
    }
  }

  private async pauseDevice(req: Request, res: Response): Promise<void> {
    try {
      const { deviceId } = req.params;
      const { reason } = req.body;
      await this.fabricManager.submitTransaction('PauseDevice', deviceId, reason || '');
      res.json({ success: true, message: `Device ${deviceId} paused` });
    } catch (error) {
      res.status(400).json({ error: 'Failed to pause device' });
    }
  }

  private async resumeDevice(req: Request, res: Response): Promise<void> {
    try {
      const { deviceId } = req.params;
      await this.fabricManager.submitTransaction('ResumeDevice', deviceId);
      res.json({ success: true, message: `Device ${deviceId} resumed` });
    } catch (error) {
      res.status(400).json({ error: 'Failed to resume device' });
    }
  }

  private async setCalibration(req: Request, res: Response): Promise<void> {
    try {
      const { deviceId, calibrationHash, version } = req.body;
      await this.fabricManager.submitTransaction(
        'SetCalibration',
        deviceId,
        calibrationHash,
        version
      );
      res.json({ success: true, message: 'Calibration updated' });
    } catch (error) {
      res.status(400).json({ error: 'Failed to set calibration' });
    }
  }

  private async getDeviceStatus(req: Request, res: Response): Promise<void> {
    try {
      const { deviceId } = req.params;
      const result = await this.fabricManager.evaluateTransaction('GetDeviceStatus', deviceId);
      res.json(JSON.parse(result));
    } catch (error) {
      res.status(404).json({ error: 'Device status not found' });
    }
  }

  async start(): Promise<void> {
    try {
      // Connect to Fabric
      await this.fabricManager.connect();

      // Start event listener
      await this.eventService.startListening();

      // Start Express server
      const port = process.env.PORT || 3001;
      this.app.listen(port, () => {
        logger.info(`API server listening on port ${port}`);
      });

    } catch (error) {
      logger.error('Failed to start API server:', error);
      process.exit(1);
    }
  }

  async stop(): Promise<void> {
    this.mqttService.disconnect();
    await this.fabricManager.disconnect();
  }
}

// Main
const server = new APIServer();

process.on('SIGINT', async () => {
  logger.info('Shutting down gracefully...');
  await server.stop();
  process.exit(0);
});

server.start().catch(error => {
  logger.error('Fatal error:', error);
  process.exit(1);
});

export default server; service implementation
