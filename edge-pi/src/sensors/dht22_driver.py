#!/usr/bin/env python3
"""
Mock DHT22 temperature and humidity sensor driver
In production, replace with actual DHT22 driver
"""

import random
import time
import logging

logger = logging.getLogger(__name__)

class DHT22Sensor:
    """Mock DHT22 temperature and humidity sensor driver"""
    
    def __init__(self):
        self.baseline_temp = 22.0  # Baseline ambient temperature
        self.baseline_humidity = 45.0  # Baseline humidity percentage
        self.noise_factor = 0.03   # 3% noise
        self.trend_factor = 0.01   # Gradual trend
        self.last_temp = self.baseline_temp
        self.last_humidity = self.baseline_humidity
        self.start_time = time.time()
        
        logger.info("DHT22 sensor initialized (mock)")
    
    def read(self):
        """Read temperature and humidity"""
        # Simulate realistic ambient readings
        elapsed = time.time() - self.start_time
        
        # Add some periodic variation (simulating day/night cycles)
        cycle_factor = 1 + 0.05 * abs(1 - (elapsed % 3600) / 1800)  # 1-hour cycles
        
        # Add gradual trend
        trend = 1 + self.trend_factor * (elapsed / 7200)  # 2-hour trend
        
        # Add noise
        noise = random.uniform(1 - self.noise_factor, 1 + self.noise_factor)
        
        # Calculate temperature
        temp = self.baseline_temp * cycle_factor * trend * noise
        temp = max(15.0, min(temp, 35.0))  # Reasonable ambient temp range
        
        # Calculate humidity (inverse relationship with temperature)
        humidity = self.baseline_humidity * (1 / cycle_factor) * trend * noise
        humidity = max(20.0, min(humidity, 80.0))  # Reasonable humidity range
        
        self.last_temp = temp
        self.last_humidity = humidity
        return temp, humidity
    
    def calibrate(self):
        """Mock calibration"""
        logger.info("DHT22 calibration completed (mock)")
        return True
