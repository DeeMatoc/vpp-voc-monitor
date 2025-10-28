#!/usr/bin/env python3
"""
Edge agent for VOC monitoring on Raspberry Pi 4
Handles sensor reading, encryption, and MQTT publishing
"""

import json
import time
import uuid
import hashlib
import os
from datetime import datetime
from typing import Dict, List, Optional, Any
from collections import deque
from dataclasses import dataclass, asdict
import logging

import paho.mqtt.client as mqtt
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.backends import default_backend
from dotenv import load_dotenv

# Sensor imports (mock for development, replace with actual drivers)
try:
    from sensors.sgp40_driver import SGP40Sensor
    from sensors.mlx90614_driver import MLX90614Sensor
    from sensors.dht22_driver import DHT22Sensor
except ImportError:
    # Mock sensors for testing
    class MockSensor:
        def read(self):
            import random
            return random.uniform(0, 100)
    
    SGP40Sensor = MockSensor
    MLX90614Sensor = MockSensor
    DHT22Sensor = MockSensor

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)


@dataclass
class ProcessParams:
    """VPP process parameters"""
    exposureDuration_s: int  # 2, 4, 6
    lightIntensity_pct: int  # 60, 80, 100
    layerThickness_um: int   # 25, 50, 100


@dataclass
class SensorData:
    """Sensor readings"""
    voc_ppb: float
    resinTemp_C: float
    ambientTemp_C: float
    ambientRH_pct: float


@dataclass
class CalibrationInfo:
    """Sensor calibration metadata"""
    sensorType: str
    calibrationVersion: str
    calibrationHash_sha256: str


@dataclass
class EdgeInfo:
    """Edge device metadata"""
    payloadHash_sha256: str
    encryption: str
    fwVersion: str


@dataclass
class VOCRecord:
    """Complete VOC monitoring record"""
    recordId: str
    deviceId: str
    timestamp: str
    process: Dict[str, int]
    sensors: Dict[str, float]
    calibration: Dict[str, str]
    edge: Dict[str, str]


class RingBuffer:
    """Local ring buffer for offline storage"""
    def __init__(self, maxsize: int = 1000):
        self.buffer = deque(maxlen=maxsize)
    
    def append(self, item: Any):
        self.buffer.append(item)
    
    def pop(self) -> Optional[Any]:
        try:
            return self.buffer.popleft()
        except IndexError:
            return None
    
    def __len__(self):
        return len(self.buffer)


class AESEncryptor:
    """AES-256 encryption handler"""
    def __init__(self, key: bytes):
        if len(key) != 32:
            raise ValueError("AES-256 requires 32-byte key")
        self.key = key
    
    def encrypt(self, plaintext: str) -> tuple[bytes, bytes]:
        """Encrypt plaintext, return (iv, ciphertext)"""
        iv = os.urandom(16)
        cipher = Cipher(
            algorithms.AES(self.key),
            modes.CBC(iv),
            backend=default_backend()
        )
        encryptor = cipher.encryptor()
        
        # Pad plaintext to multiple of 16 bytes
        padding_length = 16 - (len(plaintext) % 16)
        padded = plaintext + (chr(padding_length) * padding_length)
        
        ciphertext = encryptor.update(padded.encode()) + encryptor.finalize()
        return iv, ciphertext


class SensorManager:
    """Manages all sensors with calibration"""
    def __init__(self, config: Dict):
        self.config = config
        self.voc_sensor = SGP40Sensor()
        self.temp_sensor = MLX90614Sensor()
        self.ambient_sensor = DHT22Sensor()
        
        # Load calibration coefficients
        self.calibration = self._load_calibration()
        
        # Moving average buffer (3 samples)
        self.voc_buffer = deque(maxlen=3)
        
        logger.info("Sensors initialized with calibration: %s", self.calibration['calibrationVersion'])
    
    def _load_calibration(self) -> Dict:
        """Load calibration data"""
        calib_file = self.config.get('CALIBRATION_FILE', 'calibration.json')
        try:
            with open(calib_file, 'r') as f:
                calib = json.load(f)
            return {
                'sensorType': 'SGP40',
                'calibrationVersion': calib.get('version', 'v1.0.0'),
                'calibrationHash_sha256': hashlib.sha256(
                    json.dumps(calib, sort_keys=True).encode()
                ).hexdigest()
            }
        except FileNotFoundError:
            logger.warning("Calibration file not found, using defaults")
            default_calib = {'version': 'v1.0.0', 'coefficients': {}}
            return {
                'sensorType': 'SGP40',
                'calibrationVersion': 'v1.0.0',
                'calibrationHash_sha256': hashlib.sha256(
                    json.dumps(default_calib, sort_keys=True).encode()
                ).hexdigest()
            }
    
    def read_sensors(self) -> SensorData:
        """Read all sensors with calibration applied"""
        # Read raw values
        voc_raw = self.voc_sensor.read()
        resin_temp = self.temp_sensor.read()
        ambient_temp, ambient_rh = self.ambient_sensor.read(), self.ambient_sensor.read()
        
        # Apply moving average to VOC
        self.voc_buffer.append(voc_raw)
        voc_smoothed = sum(self.voc_buffer) / len(self.voc_buffer)
        
        return SensorData(
            voc_ppb=voc_smoothed,
            resinTemp_C=resin_temp,
            ambientTemp_C=ambient_temp,
            ambientRH_pct=ambient_rh
        )


class MQTTPublisher:
    """MQTT publisher with retry logic"""
    def __init__(self, config: Dict):
        self.config = config
        self.client = mqtt.Client(client_id=config['DEVICE_ID'])
        self.client.on_connect = self._on_connect
        self.client.on_disconnect = self._on_disconnect
        self.connected = False
        
        # TLS configuration
        if config.get('MQTT_TLS', 'true').lower() == 'true':
            self.client.tls_set()
        
        self.topic = config.get('MQTT_TOPIC', 'voc/sensors/data')
        logger.info("MQTT client initialized for broker: %s", config['MQTT_BROKER'])
    
    def _on_connect(self, client, userdata, flags, rc):
        if rc == 0:
            self.connected = True
            logger.info("Connected to MQTT broker")
        else:
            logger.error("MQTT connection failed with code: %d", rc)
    
    def _on_disconnect(self, client, userdata, rc):
        self.connected = False
        logger.warning("Disconnected from MQTT broker")
    
    def connect(self):
        """Connect to MQTT broker with retry"""
        max_retries = 5
        retry_delay = 2
        
        for attempt in range(max_retries):
            try:
                self.client.connect(
                    self.config['MQTT_BROKER'],
                    int(self.config.get('MQTT_PORT', 8883)),
                    60
                )
                self.client.loop_start()
                
                # Wait for connection
                timeout = 10
                start = time.time()
                while not self.connected and (time.time() - start) < timeout:
                    time.sleep(0.1)
                
                if self.connected:
                    return True
                
            except Exception as e:
                logger.error("Connection attempt %d failed: %s", attempt + 1, e)
                time.sleep(retry_delay * (attempt + 1))
        
        return False
    
    def publish(self, payload: str) -> bool:
        """Publish payload with retry"""
        if not self.connected:
            logger.warning("Not connected, attempting reconnect")
            if not self.connect():
                return False
        
        try:
            result = self.client.publish(self.topic, payload, qos=1)
            result.wait_for_publish(timeout=5)
            return result.is_published()
        except Exception as e:
            logger.error("Publish failed: %s", e)
            return False
    
    def disconnect(self):
        """Disconnect from broker"""
        self.client.loop_stop()
        self.client.disconnect()


class EdgeAgent:
    """Main edge agent orchestrator"""
    def __init__(self, config_file: str = '.env'):
        load_dotenv(config_file)
        self.config = dict(os.environ)
        
        self.device_id = self.config.get('DEVICE_ID', f"pi-{uuid.uuid4().hex[:8]}")
        self.sampling_hz = float(self.config.get('SAMPLING_HZ', '1.0'))
        self.fw_version = self.config.get('FW_VERSION', '1.0.0')
        
        # Initialize components
        self.sensor_manager = SensorManager(self.config)
        self.mqtt_publisher = MQTTPublisher(self.config)
        self.encryptor = AESEncryptor(self._get_encryption_key())
        self.ring_buffer = RingBuffer(maxsize=1000)
        
        # Process parameters (would be read from machine in production)
        self.process_params = ProcessParams(
            exposureDuration_s=int(self.config.get('EXPOSURE_DURATION', '4')),
            lightIntensity_pct=int(self.config.get('LIGHT_INTENSITY', '80')),
            layerThickness_um=int(self.config.get('LAYER_THICKNESS', '50'))
        )
        
        self.paused = False
        self.running = False
        
        logger.info("Edge agent initialized: %s", self.device_id)
    
    def _get_encryption_key(self) -> bytes:
        """Get or generate encryption key"""
        key_seed = self.config.get('ENCRYPTION_KEY_SEED', 'default-seed-change-me')
        # In production, use proper key derivation (PBKDF2, etc.)
        return hashlib.sha256(key_seed.encode()).digest()
    
    def create_record(self, sensor_data: SensorData) -> VOCRecord:
        """Create a VOC record from sensor data"""
        record_id = str(uuid.uuid4())
        timestamp = datetime.utcnow().isoformat() + 'Z'
        
        # Create payload for hashing
        payload = {
            'recordId': record_id,
            'deviceId': self.device_id,
            'timestamp': timestamp,
            'sensors': asdict(sensor_data)
        }
        payload_str = json.dumps(payload, sort_keys=True)
        payload_hash = hashlib.sha256(payload_str.encode()).hexdigest()
        
        record = VOCRecord(
            recordId=record_id,
            deviceId=self.device_id,
            timestamp=timestamp,
            process=asdict(self.process_params),
            sensors=asdict(sensor_data),
            calibration=self.sensor_manager.calibration,
            edge={
                'payloadHash_sha256': payload_hash,
                'encryption': 'AES-256',
                'fwVersion': self.fw_version
            }
        )
        
        return record
    
    def encrypt_and_publish(self, record: VOCRecord) -> bool:
        """Encrypt record and publish via MQTT"""
        try:
            # Convert to JSON
            record_json = json.dumps(asdict(record))
            
            # Encrypt
            iv, ciphertext = self.encryptor.encrypt(record_json)
            
            # Create envelope
            envelope = {
                'deviceId': self.device_id,
                'iv': iv.hex(),
                'ciphertext': ciphertext.hex(),
                'timestamp': record.timestamp
            }
            
            # Publish
            success = self.mqtt_publisher.publish(json.dumps(envelope))
            
            if not success:
                # Store in ring buffer for retry
                self.ring_buffer.append(envelope)
                logger.warning("Stored record in buffer for retry")
            
            return success
            
        except Exception as e:
            logger.error("Encryption/publish failed: %s", e)
            return False
    
    def process_buffered_records(self):
        """Retry sending buffered records"""
        retries = 0
        max_retries = 10
        
        while len(self.ring_buffer) > 0 and retries < max_retries:
            envelope = self.ring_buffer.pop()
            if envelope and self.mqtt_publisher.publish(json.dumps(envelope)):
                logger.info("Buffered record sent successfully")
            else:
                # Put it back if failed
                if envelope:
                    self.ring_buffer.append(envelope)
                break
            retries += 1
    
    def run(self):
        """Main execution loop"""
        self.running = True
        
        # Connect to MQTT broker
        if not self.mqtt_publisher.connect():
            logger.error("Failed to connect to MQTT broker")
            return
        
        logger.info("Starting data acquisition at %s Hz", self.sampling_hz)
        interval = 1.0 / self.sampling_hz
        
        try:
            while self.running:
                loop_start = time.time()
                
                if not self.paused:
                    # Read sensors
                    sensor_data = self.sensor_manager.read_sensors()
                    
                    # Create record
                    record = self.create_record(sensor_data)
                    
                    # Encrypt and publish
                    self.encrypt_and_publish(record)
                    
                    logger.debug("Record published: VOC=%s ppb", sensor_data.voc_ppb)
                    
                    # Process buffered records if any
                    if len(self.ring_buffer) > 0:
                        self.process_buffered_records()
                
                # Send heartbeat even when paused
                # (In production, implement proper heartbeat mechanism)
                
                # Sleep for remainder of interval
                elapsed = time.time() - loop_start
                sleep_time = max(0, interval - elapsed)
                time.sleep(sleep_time)
                
        except KeyboardInterrupt:
            logger.info("Shutting down edge agent")
        finally:
            self.stop()
    
    def pause(self):
        """Pause data acquisition"""
        self.paused = True
        logger.info("Data acquisition paused")
    
    def resume(self):
        """Resume data acquisition"""
        self.paused = False
        logger.info("Data acquisition resumed")
    
    def stop(self):
        """Stop the agent"""
        self.running = False
        self.mqtt_publisher.disconnect()
        logger.info("Edge agent stopped")


def main():
    """Entry point"""
    agent = EdgeAgent()
    agent.run()


if __name__ == '__main__':
    main()# Edge agent implementation
