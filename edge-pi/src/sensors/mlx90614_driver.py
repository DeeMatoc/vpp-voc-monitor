#!/usr/bin/env python3
"""
Mock MLX90614 temperature sensor driver
In production, replace with actual MLX90614 driver
"""

import random
import time
import logging

logger = logging.getLogger(__name__)

class MLX90614Sensor:
    """Mock MLX90614 temperature sensor driver"""
    
    def __init__(self):
        self.baseline_temp = 25.0  # Baseline temperature in Celsius
        self.noise_factor = 0.05   # 5% noise
        self.trend_factor = 0.02   # Gradual trend
        self.last_reading = self.baseline_temp
        self.start_time = time.time()
        
        logger.info("MLX90614 sensor initialized (mock)")
    
    def read(self):
        """Read temperature in Celsius"""
        # Simulate realistic temperature readings
        elapsed = time.time() - self.start_time
        
        # Add some periodic variation (simulating heating/cooling cycles)
        cycle_factor = 1 + 0.1 * abs(1 - (elapsed % 120) / 60)  # 2-minute cycles
        
        # Add gradual trend (simulating process heating)
        trend = 1 + self.trend_factor * (elapsed / 1800)  # 30-minute trend
        
        # Add noise
        noise = random.uniform(1 - self.noise_factor, 1 + self.noise_factor)
        
        # Calculate reading
        reading = self.baseline_temp * cycle_factor * trend * noise
        
        # Ensure reasonable bounds for resin temperature
        reading = max(15.0, min(reading, 80.0))
        
        self.last_reading = reading
        return reading
    
    def calibrate(self):
        """Mock calibration"""
        logger.info("MLX90614 calibration completed (mock)")
        return True
