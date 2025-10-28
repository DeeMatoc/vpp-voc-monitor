#!/usr/bin/env python3
"""
Mock SGP40 VOC sensor driver
In production, replace with actual SGP40 driver
"""

import random
import time
import logging

logger = logging.getLogger(__name__)

class SGP40Sensor:
    """Mock SGP40 VOC sensor driver"""
    
    def __init__(self):
        self.baseline_voc = 1000  # Baseline VOC level
        self.noise_factor = 0.1   # 10% noise
        self.trend_factor = 0.05  # Gradual trend
        self.last_reading = self.baseline_voc
        self.start_time = time.time()
        
        logger.info("SGP40 sensor initialized (mock)")
    
    def read(self):
        """Read VOC level in ppb"""
        # Simulate realistic VOC readings with some trend and noise
        elapsed = time.time() - self.start_time
        
        # Add some periodic variation (simulating process cycles)
        cycle_factor = 1 + 0.3 * abs(1 - (elapsed % 60) / 30)  # 30-second cycles
        
        # Add gradual trend (simulating process buildup)
        trend = 1 + self.trend_factor * (elapsed / 3600)  # Hourly trend
        
        # Add noise
        noise = random.uniform(1 - self.noise_factor, 1 + self.noise_factor)
        
        # Calculate reading
        reading = self.baseline_voc * cycle_factor * trend * noise
        
        # Ensure reasonable bounds
        reading = max(0, min(reading, 10000))
        
        self.last_reading = reading
        return reading
    
    def calibrate(self):
        """Mock calibration"""
        logger.info("SGP40 calibration completed (mock)")
        return True
