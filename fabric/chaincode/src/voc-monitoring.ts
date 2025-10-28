// fabric/chaincode/src/voc-monitoring.ts
import { Context, Contract, Info, Transaction, Returns } from 'fabric-contract-api';
import { createHash } from 'crypto';

// Data Models
interface ProcessParams {
  exposureDuration_s: 2 | 4 | 6;
  lightIntensity_pct: 60 | 80 | 100;
  layerThickness_um: 25 | 50 | 100;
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

interface VOCRecord {
  recordId: string;
  deviceId: string;
  timestamp: string;
  process: ProcessParams;
  sensors: SensorData;
  calibration: CalibrationInfo;
  edge: EdgeInfo;
  validation: ValidationResult;
}

interface Thresholds {
  voc_ppb: number;
  resinTempMin_C: number;
  resinTempMax_C: number;
  ambientTempMin_C: number;
  ambientTempMax_C: number;
  rhMin_pct: number;
  rhMax_pct: number;
  vocIQRMultiplier: number;
  vocZScoreThreshold: number;
}

interface DeviceStatus {
  deviceId: string;
  paused: boolean;
  pausedAt?: string;
  resumedAt?: string;
  pauseReason?: string;
}

interface AlertEvent {
  alertId: string;
  deviceId: string;
  timestamp: string;
  voc_ppb: number;
  threshold_ppb: number;
  process: ProcessParams;
  reason: string;
  severity: 'WARNING' | 'CRITICAL';
}

interface Stats {
  count: number;
  minVOC: number;
  maxVOC: number;
  meanVOC: number;
  minTemp: number;
  maxTemp: number;
  meanTemp: number;
  correlations: {
    exposureVOC: number;
    intensityVOC: number;
  };
}

const DEFAULT_THRESHOLDS: Thresholds = {
  voc_ppb: 2000,
  resinTempMin_C: 10,
  resinTempMax_C: 120,
  ambientTempMin_C: 0,
  ambientTempMax_C: 60,
  rhMin_pct: 0,
  rhMax_pct: 100,
  vocIQRMultiplier: 1.5,
  vocZScoreThreshold: 3.0,
};

@Info({ title: 'VOCMonitoringContract', description: 'Smart contract for VOC monitoring in VPP AM' })
export class VOCMonitoringContract extends Contract {
  
  // Initialize ledger with default configuration
  @Transaction()
  async InitLedger(ctx: Context): Promise<void> {
    console.info('Initializing VOC Monitoring Ledger');
    
    // Store default thresholds
    await ctx.stub.putState('thresholds', Buffer.from(JSON.stringify(DEFAULT_THRESHOLDS)));
    
    // Create indices composite keys collection
    await ctx.stub.putState('indices:initialized', Buffer.from('true'));
    
    console.info('Ledger initialized successfully');
  }

  // Validate and write sensor record
  @Transaction()
  async ValidateWrite(ctx: Context, recordJson: string): Promise<string> {
    const record: VOCRecord = JSON.parse(recordJson);
    
    // Check if device is paused
    const deviceStatus = await this.getDeviceStatus(ctx, record.deviceId);
    if (deviceStatus.paused) {
      record.validation = {
        status: 'REJECTED',
        reasons: [`Device ${record.deviceId} is paused`],
        alertRaised: false,
      };
      return JSON.stringify(record);
    }

    // Validate record
    const validation = await this.validateRecord(ctx, record);
    record.validation = validation;

    // If validation passed, store record
    if (validation.status === 'VALID' || validation.status === 'PAUSED') {
      await ctx.stub.putState(record.recordId, Buffer.from(JSON.stringify(record)));
      
      // Create composite keys for indexing
      await this.createIndices(ctx, record);
      
      // Emit alert event if raised
      if (validation.alertRaised) {
        const alertEvent: AlertEvent = {
          alertId: `alert-${record.recordId}`,
          deviceId: record.deviceId,
          timestamp: record.timestamp,
          voc_ppb: record.sensors.voc_ppb,
          threshold_ppb: (await this.getThresholds(ctx)).voc_ppb,
          process: record.process,
          reason: validation.reasons.join('; '),
          severity: record.sensors.voc_ppb > 5000 ? 'CRITICAL' : 'WARNING',
        };
        
        ctx.stub.setEvent('AlertEvent', Buffer.from(JSON.stringify(alertEvent)));
        
        // Store alert
        await ctx.stub.putState(alertEvent.alertId, Buffer.from(JSON.stringify(alertEvent)));
        
        // Auto-pause device if critical
        if (validation.status === 'PAUSED') {
          await this.pauseDeviceInternal(ctx, record.deviceId, validation.reasons.join('; '));
        }
      }
    }

    return JSON.stringify(record);
  }

  // Validate record against all rules
  private async validateRecord(ctx: Context, record: VOCRecord): Promise<ValidationResult> {
    const reasons: string[] = [];
    let alertRaised = false;
    let status: 'VALID' | 'REJECTED' | 'PAUSED' = 'VALID';

    // 1. Verify calibration hash presence
    if (!record.calibration.calibrationHash_sha256 || record.calibration.calibrationHash_sha256.length !== 64) {
      reasons.push('Missing or invalid calibration hash');
      status = 'REJECTED';
    }

    // 2. Range/physics checks
    const thresholds = await this.getThresholds(ctx);
    const sensors = record.sensors;

    // VOC range
    if (sensors.voc_ppb < 0 || sensors.voc_ppb > 100000) {
      reasons.push(`VOC out of range: ${sensors.voc_ppb} ppb`);
      status = 'REJECTED';
    }

    // Resin temperature
    if (sensors.resinTemp_C < thresholds.resinTempMin_C || sensors.resinTemp_C > thresholds.resinTempMax_C) {
      reasons.push(`Resin temp out of range: ${sensors.resinTemp_C}°C`);
      status = 'REJECTED';
    }

    // Ambient temperature
    if (sensors.ambientTemp_C < thresholds.ambientTempMin_C || sensors.ambientTemp_C > thresholds.ambientTempMax_C) {
      reasons.push(`Ambient temp out of range: ${sensors.ambientTemp_C}°C`);
      status = 'REJECTED';
    }

    // Relative humidity
    if (sensors.ambientRH_pct < thresholds.rhMin_pct || sensors.ambientRH_pct > thresholds.rhMax_pct) {
      reasons.push(`Humidity out of range: ${sensors.ambientRH_pct}%`);
      status = 'REJECTED';
    }

    // 3. Threshold logic
    if (sensors.voc_ppb > thresholds.voc_ppb) {
      reasons.push(`VOC exceeds threshold: ${sensors.voc_ppb} > ${thresholds.voc_ppb} ppb`);
      alertRaised = true;
      status = 'PAUSED';
    }

    // 4. Outlier detection (simplified IQR/z-score check)
    const isOutlier = await this.detectOutlier(ctx, record.deviceId, sensors.voc_ppb);
    if (isOutlier) {
      reasons.push(`VOC spike detected (outlier): ${sensors.voc_ppb} ppb`);
      alertRaised = true;
    }

    // 5. Hash consistency check
    if (!this.verifyPayloadHash(record)) {
      reasons.push('Payload hash mismatch');
      status = 'REJECTED';
    }

    return { status, reasons, alertRaised };
  }

  // Simple outlier detection using recent history
  private async detectOutlier(ctx: Context, deviceId: string, currentVOC: number): Promise<boolean> {
    const recentRecords = await this.getRecentRecords(ctx, deviceId, 20);
    if (recentRecords.length < 10) return false; // Need baseline

    const values = recentRecords.map(r => r.sensors.voc_ppb);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((sq, n) => sq + Math.pow(n - mean, 2), 0) / values.length;
    const stdDev = Math.sqrt(variance);

    const thresholds = await this.getThresholds(ctx);
    const zScore = Math.abs((currentVOC - mean) / stdDev);

    return zScore > thresholds.vocZScoreThreshold;
  }

  // Verify payload hash
  private verifyPayloadHash(record: VOCRecord): boolean {
    // Simplified: in production, recompute hash from raw payload
    // Here we assume edge has provided correct hash
    return record.edge.payloadHash_sha256.length === 64;
  }

  // Create composite key indices
  private async createIndices(ctx: Context, record: VOCRecord): Promise<void> {
    // Index by deviceId + timestamp
    const deviceTimeKey = ctx.stub.createCompositeKey('deviceTime', [
      record.deviceId,
      record.timestamp,
    ]);
    await ctx.stub.putState(deviceTimeKey, Buffer.from(record.recordId));

    // Index by process params
    const processKey = ctx.stub.createCompositeKey('process', [
      record.process.exposureDuration_s.toString(),
      record.process.lightIntensity_pct.toString(),
      record.process.layerThickness_um.toString(),
      record.timestamp,
    ]);
    await ctx.stub.putState(processKey, Buffer.from(record.recordId));
  }

  // Query: Get specific record
  @Transaction(false)
  @Returns('string')
  async GetRecord(ctx: Context, recordId: string): Promise<string> {
    const recordBytes = await ctx.stub.getState(recordId);
    if (!recordBytes || recordBytes.length === 0) {
      throw new Error(`Record ${recordId} not found`);
    }
    return recordBytes.toString();
  }

  // Query: List records with filters
  @Transaction(false)
  @Returns('string')
  async ListRecords(
    ctx: Context,
    deviceId?: string,
    startTime?: string,
    endTime?: string
  ): Promise<string> {
    const records: VOCRecord[] = [];

    if (deviceId) {
      // Query by deviceId + time range
      const startKey = ctx.stub.createCompositeKey('deviceTime', [deviceId, startTime || '']);
      const endKey = ctx.stub.createCompositeKey('deviceTime', [deviceId, endTime || '\uffff']);
      
      const iterator = await ctx.stub.getStateByRange(startKey, endKey);
      let result = await iterator.next();
      
      while (!result.done) {
        const recordId = result.value.value.toString();
        const recordBytes = await ctx.stub.getState(recordId);
        if (recordBytes && recordBytes.length > 0) {
          records.push(JSON.parse(recordBytes.toString()));
        }
        result = await iterator.next();
      }
      await iterator.close();
    } else {
      // Full scan (limit to 100 for performance)
      const iterator = await ctx.stub.getStateByRange('', '');
      let result = await iterator.next();
      let count = 0;
      
      while (!result.done && count < 100) {
        const key = result.value.key;
        if (!key.startsWith('thresholds') && !key.startsWith('device:') && !key.startsWith('alert-')) {
          try {
            const record = JSON.parse(result.value.value.toString());
            if (record.recordId) {
              records.push(record);
              count++;
            }
          } catch (e) {
            // Skip non-record entries
          }
        }
        result = await iterator.next();
      }
      await iterator.close();
    }

    return JSON.stringify(records);
  }

  // Query: Get latest record for device
  @Transaction(false)
  @Returns('string')
  async GetLatestByDevice(ctx: Context, deviceId: string): Promise<string> {
    const records = await this.getRecentRecords(ctx, deviceId, 1);
    if (records.length === 0) {
      throw new Error(`No records found for device ${deviceId}`);
    }
    return JSON.stringify(records[0]);
  }

  // Get recent records (internal helper)
  private async getRecentRecords(ctx: Context, deviceId: string, limit: number): Promise<VOCRecord[]> {
    const records: VOCRecord[] = [];
    const startKey = ctx.stub.createCompositeKey('deviceTime', [deviceId, '']);
    const endKey = ctx.stub.createCompositeKey('deviceTime', [deviceId, '\uffff']);
    
    const iterator = await ctx.stub.getStateByRange(startKey, endKey);
    let result = await iterator.next();
    const recordIds: string[] = [];
    
    while (!result.done) {
      recordIds.push(result.value.value.toString());
      result = await iterator.next();
    }
    await iterator.close();

    // Get most recent N records
    const recentIds = recordIds.slice(-limit);
    for (const id of recentIds) {
      const recordBytes = await ctx.stub.getState(id);
      if (recordBytes && recordBytes.length > 0) {
        records.push(JSON.parse(recordBytes.toString()));
      }
    }

    return records.reverse();
  }

  // Query: Get alerts
  @Transaction(false)
  @Returns('string')
  async GetAlerts(ctx: Context, startTime?: string, endTime?: string): Promise<string> {
    const alerts: AlertEvent[] = [];
    const iterator = await ctx.stub.getStateByRange('alert-', 'alert-\uffff');
    let result = await iterator.next();
    
    while (!result.done) {
      const alert: AlertEvent = JSON.parse(result.value.value.toString());
      if ((!startTime || alert.timestamp >= startTime) && (!endTime || alert.timestamp <= endTime)) {
        alerts.push(alert);
      }
      result = await iterator.next();
    }
    await iterator.close();

    return JSON.stringify(alerts);
  }

  // Query: Get statistics
  @Transaction(false)
  @Returns('string')
  async Stats(ctx: Context, deviceId?: string, startTime?: string, endTime?: string): Promise<string> {
    const recordsJson = await this.ListRecords(ctx, deviceId, startTime, endTime);
    const records: VOCRecord[] = JSON.parse(recordsJson);

    if (records.length === 0) {
      return JSON.stringify({ count: 0 });
    }

    const vocValues = records.map(r => r.sensors.voc_ppb);
    const tempValues = records.map(r => r.sensors.resinTemp_C);

    const stats: Stats = {
      count: records.length,
      minVOC: Math.min(...vocValues),
      maxVOC: Math.max(...vocValues),
      meanVOC: vocValues.reduce((a, b) => a + b, 0) / vocValues.length,
      minTemp: Math.min(...tempValues),
      maxTemp: Math.max(...tempValues),
      meanTemp: tempValues.reduce((a, b) => a + b, 0) / tempValues.length,
      correlations: this.calculateCorrelations(records),
    };

    return JSON.stringify(stats);
  }

  // Calculate correlations
  private calculateCorrelations(records: VOCRecord[]): { exposureVOC: number; intensityVOC: number } {
    const exposures = records.map(r => r.process.exposureDuration_s);
    const intensities = records.map(r => r.process.lightIntensity_pct);
    const vocs = records.map(r => r.sensors.voc_ppb);

    return {
      exposureVOC: this.pearsonCorrelation(exposures, vocs),
      intensityVOC: this.pearsonCorrelation(intensities, vocs),
    };
  }

  // Pearson correlation coefficient
  private pearsonCorrelation(x: number[], y: number[]): number {
    const n = x.length;
    const sumX = x.reduce((a, b) => a + b, 0);
    const sumY = y.reduce((a, b) => a + b, 0);
    const sumXY = x.reduce((sum, xi, i) => sum + xi * y[i], 0);
    const sumX2 = x.reduce((sum, xi) => sum + xi * xi, 0);
    const sumY2 = y.reduce((sum, yi) => sum + yi * yi, 0);

    const numerator = n * sumXY - sumX * sumY;
    const denominator = Math.sqrt((n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY));

    return denominator === 0 ? 0 : numerator / denominator;
  }

  // Admin: Set thresholds
  @Transaction()
  async SetThresholds(ctx: Context, thresholdsJson: string): Promise<void> {
    const thresholds: Thresholds = JSON.parse(thresholdsJson);
    await ctx.stub.putState('thresholds', Buffer.from(JSON.stringify(thresholds)));
    console.info(`Thresholds updated: ${thresholdsJson}`);
  }

  // Get current thresholds
  private async getThresholds(ctx: Context): Promise<Thresholds> {
    const thresholdsBytes = await ctx.stub.getState('thresholds');
    if (!thresholdsBytes || thresholdsBytes.length === 0) {
      return DEFAULT_THRESHOLDS;
    }
    return JSON.parse(thresholdsBytes.toString());
  }

  // Admin: Pause device
  @Transaction()
  async PauseDevice(ctx: Context, deviceId: string, reason?: string): Promise<void> {
    await this.pauseDeviceInternal(ctx, deviceId, reason || 'Manual pause');
  }

  // Internal pause device
  private async pauseDeviceInternal(ctx: Context, deviceId: string, reason: string): Promise<void> {
    const status: DeviceStatus = {
      deviceId,
      paused: true,
      pausedAt: new Date().toISOString(),
      pauseReason: reason,
    };
    await ctx.stub.putState(`device:${deviceId}:status`, Buffer.from(JSON.stringify(status)));
    console.info(`Device ${deviceId} paused: ${reason}`);
  }

  // Admin: Resume device
  @Transaction()
  async ResumeDevice(ctx: Context, deviceId: string): Promise<void> {
    const status: DeviceStatus = {
      deviceId,
      paused: false,
      resumedAt: new Date().toISOString(),
    };
    await ctx.stub.putState(`device:${deviceId}:status`, Buffer.from(JSON.stringify(status)));
    console.info(`Device ${deviceId} resumed`);
  }

  // Get device status
  private async getDeviceStatus(ctx: Context, deviceId: string): Promise<DeviceStatus> {
    const statusBytes = await ctx.stub.getState(`device:${deviceId}:status`);
    if (!statusBytes || statusBytes.length === 0) {
      return { deviceId, paused: false };
    }
    return JSON.parse(statusBytes.toString());
  }

  // Query: Get device status
  @Transaction(false)
  @Returns('string')
  async GetDeviceStatus(ctx: Context, deviceId: string): Promise<string> {
    const status = await this.getDeviceStatus(ctx, deviceId);
    return JSON.stringify(status);
  }

  // Admin: Set calibration
  @Transaction()
  async SetCalibration(ctx: Context, deviceId: string, calibrationHash: string, version: string): Promise<void> {
    const calibration = {
      deviceId,
      calibrationHash_sha256: calibrationHash,
      calibrationVersion: version,
      updatedAt: new Date().toISOString(),
    };
    await ctx.stub.putState(`device:${deviceId}:calibration`, Buffer.from(JSON.stringify(calibration)));
    console.info(`Calibration set for device ${deviceId}: ${version}`);
  }

  // Query: Get calibration
  @Transaction(false)
  @Returns('string')
  async GetCalibration(ctx: Context, deviceId: string): Promise<string> {
    const calibrationBytes = await ctx.stub.getState(`device:${deviceId}:calibration`);
    if (!calibrationBytes || calibrationBytes.length === 0) {
      throw new Error(`No calibration found for device ${deviceId}`);
    }
    return calibrationBytes.toString();
  }
}// Chaincode implementation
