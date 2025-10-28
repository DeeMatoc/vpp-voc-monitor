@echo off
REM Test script for VOC Monitoring System

echo Testing VOC Monitoring System...

REM Test API health
echo [TEST] Testing API health endpoint...
curl -f http://localhost:3001/health >nul 2>&1
if %errorlevel% equ 0 (
    echo [TEST] ✓ API service is healthy
) else (
    echo [ERROR] ✗ API service is not responding
    exit /b 1
)

REM Test web dashboard
echo [TEST] Testing web dashboard...
curl -f http://localhost:3000 >nul 2>&1
if %errorlevel% equ 0 (
    echo [TEST] ✓ Web dashboard is accessible
) else (
    echo [ERROR] ✗ Web dashboard is not accessible
    exit /b 1
)

REM Test Prometheus
echo [TEST] Testing Prometheus...
curl -f http://localhost:9091 >nul 2>&1
if %errorlevel% equ 0 (
    echo [TEST] ✓ Prometheus is accessible
) else (
    echo [WARNING] ⚠ Prometheus is not accessible
)

REM Test Grafana
echo [TEST] Testing Grafana...
curl -f http://localhost:3002 >nul 2>&1
if %errorlevel% equ 0 (
    echo [TEST] ✓ Grafana is accessible
) else (
    echo [WARNING] ⚠ Grafana is not accessible
)

REM Test data ingestion
echo [TEST] Testing data ingestion...
echo {"recordId":"test-%date%","deviceId":"test-device","timestamp":"%date%T%time%Z","process":{"exposureDuration_s":4,"lightIntensity_pct":80,"layerThickness_um":50},"sensors":{"voc_ppb":1500,"resinTemp_C":25.0,"ambientTemp_C":22.0,"ambientRH_pct":45.0},"calibration":{"sensorType":"SGP40","calibrationVersion":"v1.0.0","calibrationHash_sha256":"abcd1234567890abcdef1234567890abcdef1234567890abcdef1234567890"},"edge":{"payloadHash_sha256":"abcd1234567890abcdef1234567890abcdef1234567890abcdef1234567890","encryption":"AES-256","fwVersion":"1.0.0"}} | curl -X POST http://localhost:3001/api/v1/ingest -H "Content-Type: application/json" -d @- >nul 2>&1
if %errorlevel% equ 0 (
    echo [TEST] ✓ Data ingestion is working
) else (
    echo [WARNING] ⚠ Data ingestion test failed
)

echo [TEST] System test completed!
echo.
echo Services status:
echo   Dashboard: http://localhost:3000
echo   API: http://localhost:3001
echo   Grafana: http://localhost:3002 (admin/admin)
echo   Prometheus: http://localhost:9091
echo.
echo To view logs: docker-compose logs -f [service-name]
echo To stop: .\scripts\stop-local.bat
