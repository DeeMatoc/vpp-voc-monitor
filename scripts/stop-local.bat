@echo off
REM Windows batch script to stop VOC Monitoring System

echo Stopping VOC Monitoring System...
docker-compose down -v
echo [INFO] All services stopped and volumes removed.
