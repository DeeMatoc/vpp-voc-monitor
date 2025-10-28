// web/src/App.tsx
import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Link } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import axios from 'axios';

// Configure axios
const API_BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:3001/api/v1';
const api = axios.create({ baseURL: API_BASE_URL });

// Types
interface VOCRecord {
  recordId: string;
  deviceId: string;
  timestamp: string;
  process: {
    exposureDuration_s: number;
    lightIntensity_pct: number;
    layerThickness_um: number;
  };
  sensors: {
    voc_ppb: number;
    resinTemp_C: number;
    ambientTemp_C: number;
    ambientRH_pct: number;
  };
  validation?: {
    status: string;
    reasons: string[];
    alertRaised: boolean;
  };
}

interface Alert {
  alertId: string;
  deviceId: string;
  timestamp: string;
  voc_ppb: number;
  threshold_ppb: number;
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

// Navigation Component
const Navigation: React.FC = () => {
  return (
    <nav className="bg-blue-600 text-white p-4 shadow-lg">
      <div className="container mx-auto flex items-center justify-between">
        <h1 className="text-2xl font-bold">VOC Monitoring System</h1>
        <div className="flex space-x-6">
          <Link to="/" className="hover:text-blue-200 transition">Dashboard</Link>
          <Link to="/alerts" className="hover:text-blue-200 transition">Alerts</Link>
          <Link to="/devices" className="hover:text-blue-200 transition">Devices</Link>
          <Link to="/records" className="hover:text-blue-200 transition">Records</Link>
          <Link to="/audit" className="hover:text-blue-200 transition">Audit</Link>
        </div>
      </div>
    </nav>
  );
};

// Live Dashboard Component
const LiveDashboard: React.FC = () => {
  const [records, setRecords] = useState<VOCRecord[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 5000); // Poll every 5 seconds
    return () => clearInterval(interval);
  }, []);

  const fetchData = async () => {
    try {
      const [recordsRes, statsRes] = await Promise.all([
        api.get('/records', { params: { limit: 50 } }),
        api.get('/stats')
      ]);
      setRecords(recordsRes.data);
      setStats(statsRes.data);
      setLoading(false);
    } catch (error) {
      console.error('Failed to fetch data:', error);
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center h-screen">Loading...</div>;
  }

  const latestRecord = records[0];
  const chartData = records.slice(0, 20).reverse().map(r => ({
    time: new Date(r.timestamp).toLocaleTimeString(),
    voc: r.sensors.voc_ppb,
    temp: r.sensors.resinTemp_C,
    ambient: r.sensors.ambientTemp_C
  }));

  return (
    <div className="container mx-auto p-6">
      <h2 className="text-3xl font-bold mb-6">Live Monitoring Dashboard</h2>

      {/* Current Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-white p-6 rounded-lg shadow-md">
          <h3 className="text-gray-500 text-sm font-medium mb-2">VOC Level</h3>
          <p className="text-3xl font-bold text-blue-600">
            {latestRecord?.sensors.voc_ppb.toFixed(0) || 'N/A'} ppb
          </p>
          <p className="text-sm text-gray-400 mt-1">
            {latestRecord ? new Date(latestRecord.timestamp).toLocaleTimeString() : ''}
          </p>
        </div>

        <div className="bg-white p-6 rounded-lg shadow-md">
          <h3 className="text-gray-500 text-sm font-medium mb-2">Resin Temperature</h3>
          <p className="text-3xl font-bold text-orange-600">
            {latestRecord?.sensors.resinTemp_C.toFixed(1) || 'N/A'} °C
          </p>
        </div>

        <div className="bg-white p-6 rounded-lg shadow-md">
          <h3 className="text-gray-500 text-sm font-medium mb-2">Ambient Temp</h3>
          <p className="text-3xl font-bold text-green-600">
            {latestRecord?.sensors.ambientTemp_C.toFixed(1) || 'N/A'} °C
          </p>
        </div>

        <div className="bg-white p-6 rounded-lg shadow-md">
          <h3 className="text-gray-500 text-sm font-medium mb-2">Humidity</h3>
          <p className="text-3xl font-bold text-teal-600">
            {latestRecord?.sensors.ambientRH_pct.toFixed(1) || 'N/A'} %
          </p>
        </div>
      </div>

      {/* Process Parameters */}
      {latestRecord && (
        <div className="bg-white p-6 rounded-lg shadow-md mb-6">
          <h3 className="text-xl font-bold mb-4">Current Process Parameters</h3>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <span className="text-gray-600">Exposure Duration:</span>
              <span className="ml-2 font-semibold">{latestRecord.process.exposureDuration_s}s</span>
            </div>
            <div>
              <span className="text-gray-600">Light Intensity:</span>
              <span className="ml-2 font-semibold">{latestRecord.process.lightIntensity_pct}%</span>
            </div>
            <div>
              <span className="text-gray-600">Layer Thickness:</span>
              <span className="ml-2 font-semibold">{latestRecord.process.layerThickness_um}μm</span>
            </div>
          </div>
        </div>
      )}

      {/* Charts */}
      <div className="bg-white p-6 rounded-lg shadow-md mb-6">
        <h3 className="text-xl font-bold mb-4">VOC Trend (Last 20 readings)</h3>
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="time" />
            <YAxis yAxisId="left" label={{ value: 'VOC (ppb)', angle: -90, position: 'insideLeft' }} />
            <YAxis yAxisId="right" orientation="right" label={{ value: 'Temp (°C)', angle: 90, position: 'insideRight' }} />
            <Tooltip />
            <Legend />
            <Line yAxisId="left" type="monotone" dataKey="voc" stroke="#2563eb" strokeWidth={2} name="VOC (ppb)" />
            <Line yAxisId="right" type="monotone" dataKey="temp" stroke="#ea580c" strokeWidth={2} name="Resin Temp (°C)" />
            <Line yAxisId="right" type="monotone" dataKey="ambient" stroke="#16a34a" strokeWidth={2} name="Ambient Temp (°C)" />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Statistics */}
      {stats && (
        <div className="bg-white p-6 rounded-lg shadow-md">
          <h3 className="text-xl font-bold mb-4">Statistics (All Records)</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <p className="text-gray-600">Total Records</p>
              <p className="text-2xl font-bold">{stats.count}</p>
            </div>
            <div>
              <p className="text-gray-600">Mean VOC</p>
              <p className="text-2xl font-bold">{stats.meanVOC.toFixed(0)} ppb</p>
            </div>
            <div>
              <p className="text-gray-600">Max VOC</p>
              <p className="text-2xl font-bold">{stats.maxVOC.toFixed(0)} ppb</p>
            </div>
            <div>
              <p className="text-gray-600">Mean Temp</p>
              <p className="text-2xl font-bold">{stats.meanTemp.toFixed(1)} °C</p>
            </div>
          </div>
          <div className="mt-4 pt-4 border-t">
            <h4 className="font-semibold mb-2">Correlations</h4>
            <p className="text-sm">Exposure-VOC: <span className="font-mono">{stats.correlations.exposureVOC.toFixed(3)}</span></p>
            <p className="text-sm">Intensity-VOC: <span className="font-mono">{stats.correlations.intensityVOC.toFixed(3)}</span></p>
          </div>
        </div>
      )}
    </div>
  );
};

// Alerts Component
const AlertsPage: React.FC = () => {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchAlerts();
    const interval = setInterval(fetchAlerts, 10000);
    return () => clearInterval(interval);
  }, []);

  const fetchAlerts = async () => {
    try {
      const response = await api.get('/alerts');
      setAlerts(response.data);
      setLoading(false);
    } catch (error) {
      console.error('Failed to fetch alerts:', error);
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center h-screen">Loading alerts...</div>;
  }

  return (
    <div className="container mx-auto p-6">
      <h2 className="text-3xl font-bold mb-6">Alert History</h2>

      <div className="bg-white rounded-lg shadow-md overflow-hidden">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Timestamp</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Device</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">VOC Level</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Threshold</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Severity</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">Reason</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {alerts.map((alert) => (
              <tr key={alert.alertId} className="hover:bg-gray-50">
                <td className="px-6 py-4 whitespace-nowrap text-sm">
                  {new Date(alert.timestamp).toLocaleString()}
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm font-mono">{alert.deviceId}</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm font-bold text-red-600">
                  {alert.voc_ppb.toFixed(0)} ppb
                </td>
                <td className="px-6 py-4 whitespace-nowrap text-sm">{alert.threshold_ppb} ppb</td>
                <td className="px-6 py-4 whitespace-nowrap">
                  <span className={`px-2 py-1 text-xs font-semibold rounded ${
                    alert.severity === 'CRITICAL' ? 'bg-red-100 text-red-800' : 'bg-yellow-100 text-yellow-800'
                  }`}>
                    {alert.severity}
                  </span>
                </td>
                <td className="px-6 py-4 text-sm text-gray-600">{alert.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {alerts.length === 0 && (
          <div className="text-center py-12 text-gray-500">
            No alerts recorded
          </div>
        )}
      </div>
    </div>
  );
};

// Devices Component
const DevicesPage: React.FC = () => {
  const [devices, setDevices] = useState<string[]>([]);
  const [selectedDevice, setSelectedDevice] = useState<string>('');
  const [deviceStatus, setDeviceStatus] = useState<any>(null);

  useEffect(() => {
    fetchDevices();
  }, []);

  const fetchDevices = async () => {
    try {
      const response = await api.get('/records');
      const records: VOCRecord[] = response.data;
      const uniqueDevices = [...new Set(records.map(r => r.deviceId))];
      setDevices(uniqueDevices);
      if (uniqueDevices.length > 0) {
        setSelectedDevice(uniqueDevices[0]);
      }
    } catch (error) {
      console.error('Failed to fetch devices:', error);
    }
  };

  useEffect(() => {
    if (selectedDevice) {
      fetchDeviceStatus();
    }
  }, [selectedDevice]);

  const fetchDeviceStatus = async () => {
    try {
      const response = await api.get(`/admin/devices/${selectedDevice}/status`);
      setDeviceStatus(response.data);
    } catch (error) {
      console.error('Failed to fetch device status:', error);
    }
  };

  const handlePauseDevice = async () => {
    try {
      await api.post(`/admin/devices/${selectedDevice}/pause`, {
        reason: 'Manual pause from dashboard'
      });
      fetchDeviceStatus();
    } catch (error) {
      console.error('Failed to pause device:', error);
    }
  };

  const handleResumeDevice = async () => {
    try {
      await api.post(`/admin/devices/${selectedDevice}/resume`);
      fetchDeviceStatus();
    } catch (error) {
      console.error('Failed to resume device:', error);
    }
  };

  return (
    <div className="container mx-auto p-6">
      <h2 className="text-3xl font-bold mb-6">Device Management</h2>

      <div className="bg-white p-6 rounded-lg shadow-md">
        <div className="mb-4">
          <label className="block text-sm font-medium text-gray-700 mb-2">Select Device</label>
          <select
            value={selectedDevice}
            onChange={(e) => setSelectedDevice(e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            {devices.map(device => (
              <option key={device} value={device}>{device}</option>
            ))}
          </select>
        </div>

        {deviceStatus && (
          <div className="mt-6">
            <h3 className="text-xl font-bold mb-4">Device Status</h3>
            <div className="space-y-2">
              <p><span className="font-semibold">Device ID:</span> <span className="font-mono">{deviceStatus.deviceId}</span></p>
              <p>
                <span className="font-semibold">Status:</span>
                <span className={`ml-2 px-2 py-1 text-sm font-semibold rounded ${
                  deviceStatus.paused ? 'bg-red-100 text-red-800' : 'bg-green-100 text-green-800'
                }`}>
                  {deviceStatus.paused ? 'PAUSED' : 'ACTIVE'}
                </span>
              </p>
              {deviceStatus.pausedAt && (
                <p><span className="font-semibold">Paused At:</span> {new Date(deviceStatus.pausedAt).toLocaleString()}</p>
              )}
              {deviceStatus.pauseReason && (
                <p><span className="font-semibold">Reason:</span> {deviceStatus.pauseReason}</p>
              )}
              {deviceStatus.resumedAt && (
                <p><span className="font-semibold">Resumed At:</span> {new Date(deviceStatus.resumedAt).toLocaleString()}</p>
              )}
            </div>

            <div className="mt-6 flex space-x-4">
              <button
                onClick={handlePauseDevice}
                disabled={deviceStatus.paused}
                className="px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700 disabled:bg-gray-300 disabled:cursor-not-allowed"
              >
                Pause Device
              </button>
              <button
                onClick={handleResumeDevice}
                disabled={!deviceStatus.paused}
                className="px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 disabled:bg-gray-300 disabled:cursor-not-allowed"
              >
                Resume Device
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// Records Explorer Component
const RecordsPage: React.FC = () => {
  const [records, setRecords] = useState<VOCRecord[]>([]);
  const [selectedRecord, setSelectedRecord] = useState<VOCRecord | null>(null);

  useEffect(() => {
    fetchRecords();
  }, []);

  const fetchRecords = async () => {
    try {
      const response = await api.get('/records');
      setRecords(response.data);
    } catch (error) {
      console.error('Failed to fetch records:', error);
    }
  };

  return (
    <div className="container mx-auto p-6">
      <h2 className="text-3xl font-bold mb-6">Records Explorer</h2>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Records List */}
        <div className="bg-white rounded-lg shadow-md overflow-hidden">
          <div className="p-4 bg-gray-50 border-b">
            <h3 className="text-lg font-bold">All Records</h3>
          </div>
          <div className="overflow-y-auto max-h-96">
            {records.map((record) => (
              <div
                key={record.recordId}
                onClick={() => setSelectedRecord(record)}
                className="p-4 border-b hover:bg-blue-50 cursor-pointer"
              >
                <div className="flex justify-between items-center">
                  <div>
                    <p className="font-mono text-sm">{record.deviceId}</p>
                    <p className="text-xs text-gray-500">
                      {new Date(record.timestamp).toLocaleString()}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-bold text-blue-600">
                      {record.sensors.voc_ppb.toFixed(0)} ppb
                    </p>
                    <span className={`text-xs px-2 py-1 rounded ${
                      record.validation?.status === 'VALID' ? 'bg-green-100 text-green-800' :
                      record.validation?.status === 'PAUSED' ? 'bg-yellow-100 text-yellow-800' :
                      'bg-red-100 text-red-800'
                    }`}>
                      {record.validation?.status || 'UNKNOWN'}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Record Details */}
        <div className="bg-white rounded-lg shadow-md">
          <div className="p-4 bg-gray-50 border-b">
            <h3 className="text-lg font-bold">Record Details</h3>
          </div>
          {selectedRecord ? (
            <div className="p-4 space-y-4">
              <div>
                <h4 className="font-semibold text-sm text-gray-600 mb-2">Record ID</h4>
                <p className="font-mono text-sm break-all">{selectedRecord.recordId}</p>
              </div>
              <div>
                <h4 className="font-semibold text-sm text-gray-600 mb-2">Device ID</h4>
                <p className="font-mono text-sm">{selectedRecord.deviceId}</p>
              </div>
              <div>
                <h4 className="font-semibold text-sm text-gray-600 mb-2">Timestamp</h4>
                <p className="text-sm">{new Date(selectedRecord.timestamp).toLocaleString()}</p>
              </div>
              <div>
                <h4 className="font-semibold text-sm text-gray-600 mb-2">Sensor Data</h4>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div>VOC: <span className="font-semibold">{selectedRecord.sensors.voc_ppb.toFixed(1)} ppb</span></div>
                  <div>Resin Temp: <span className="font-semibold">{selectedRecord.sensors.resinTemp_C.toFixed(1)} °C</span></div>
                  <div>Ambient Temp: <span className="font-semibold">{selectedRecord.sensors.ambientTemp_C.toFixed(1)} °C</span></div>
                  <div>Humidity: <span className="font-semibold">{selectedRecord.sensors.ambientRH_pct.toFixed(1)} %</span></div>
                </div>
              </div>
              <div>
                <h4 className="font-semibold text-sm text-gray-600 mb-2">Process Parameters</h4>
                <div className="text-sm space-y-1">
                  <p>Exposure: <span className="font-semibold">{selectedRecord.process.exposureDuration_s}s</span></p>
                  <p>Intensity: <span className="font-semibold">{selectedRecord.process.lightIntensity_pct}%</span></p>
                  <p>Layer: <span className="font-semibold">{selectedRecord.process.layerThickness_um}μm</span></p>
                </div>
              </div>
              <div>
                <h4 className="font-semibold text-sm text-gray-600 mb-2">Calibration</h4>
                <div className="text-sm space-y-1">
                  <p>Type: <span className="font-semibold">{selectedRecord.calibration.sensorType}</span></p>
                  <p>Version: <span className="font-semibold">{selectedRecord.calibration.calibrationVersion}</span></p>
                  <p className="break-all">Hash: <span className="font-mono text-xs">{selectedRecord.calibration.calibrationHash_sha256}</span></p>
                </div>
              </div>
              <div>
                <h4 className="font-semibold text-sm text-gray-600 mb-2">Edge Metadata</h4>
                <div className="text-sm space-y-1">
                  <p>Encryption: <span className="font-semibold">{selectedRecord.edge.encryption}</span></p>
                  <p>FW Version: <span className="font-semibold">{selectedRecord.edge.fwVersion}</span></p>
                  <p className="break-all">Payload Hash: <span className="font-mono text-xs">{selectedRecord.edge.payloadHash_sha256}</span></p>
                </div>
              </div>
              {selectedRecord.validation && (
                <div>
                  <h4 className="font-semibold text-sm text-gray-600 mb-2">Validation</h4>
                  <div className="text-sm space-y-1">
                    <p>Status: <span className={`font-semibold ${
                      selectedRecord.validation.status === 'VALID' ? 'text-green-600' :
                      selectedRecord.validation.status === 'PAUSED' ? 'text-yellow-600' :
                      'text-red-600'
                    }`}>{selectedRecord.validation.status}</span></p>
                    <p>Alert Raised: <span className="font-semibold">{selectedRecord.validation.alertRaised ? 'Yes' : 'No'}</span></p>
                    {selectedRecord.validation.reasons.length > 0 && (
                      <div>
                        <p className="font-semibold mt-2">Reasons:</p>
                        <ul className="list-disc list-inside text-red-600">
                          {selectedRecord.validation.reasons.map((reason, idx) => (
                            <li key={idx}>{reason}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-12 text-center text-gray-500">
              Select a record to view details
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// Audit/Provenance Component
const AuditPage: React.FC = () => {
  const [records, setRecords] = useState<VOCRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    fetchRecords();
  }, []);

  const fetchRecords = async () => {
    try {
      const response = await api.get('/records');
      setRecords(response.data);
    } catch (error) {
      console.error('Failed to fetch records:', error);
    }
  };

  const exportToCSV = () => {
    const headers = ['Timestamp', 'Device ID', 'VOC (ppb)', 'Resin Temp (°C)', 'Ambient Temp (°C)', 'Humidity (%)', 'Status', 'Record ID'];
    const rows = records.map(r => [
      r.timestamp,
      r.deviceId,
      r.sensors.voc_ppb,
      r.sensors.resinTemp_C,
      r.sensors.ambientTemp_C,
      r.sensors.ambientRH_pct,
      r.validation?.status || 'UNKNOWN',
      r.recordId
    ]);

    const csv = [headers, ...rows].map(row => row.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voc-records-${new Date().toISOString()}.csv`;
    a.click();
  };

  const filteredRecords = records.filter(r =>
    r.deviceId.toLowerCase().includes(searchQuery.toLowerCase()) ||
    r.recordId.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="container mx-auto p-6">
      <h2 className="text-3xl font-bold mb-6">Audit Trail & Provenance</h2>

      <div className="bg-white p-6 rounded-lg shadow-md mb-6">
        <div className="flex justify-between items-center mb-4">
          <input
            type="text"
            placeholder="Search by device ID or record ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="flex-1 px-4 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <button
            onClick={exportToCSV}
            className="ml-4 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700"
          >
            Export CSV
          </button>
        </div>

        <div className="text-sm text-gray-600 mb-4">
          Total Records: <span className="font-semibold">{filteredRecords.length}</span>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Timestamp</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Device</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">VOC</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Calibration</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Hash</th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {filteredRecords.map((record) => (
                <tr key={record.recordId} className="hover:bg-gray-50">
                  <td className="px-4 py-3 whitespace-nowrap text-sm">
                    {new Date(record.timestamp).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm font-mono">
                    {record.deviceId}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm font-semibold">
                    {record.sensors.voc_ppb.toFixed(0)} ppb
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`px-2 py-1 text-xs font-semibold rounded ${
                      record.validation?.status === 'VALID' ? 'bg-green-100 text-green-800' :
                      record.validation?.status === 'PAUSED' ? 'bg-yellow-100 text-yellow-800' :
                      'bg-red-100 text-red-800'
                    }`}>
                      {record.validation?.status || 'UNKNOWN'}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-sm">
                    {record.calibration.calibrationVersion}
                  </td>
                  <td className="px-4 py-3 text-sm font-mono text-gray-500">
                    {record.edge.payloadHash_sha256.substring(0, 12)}...
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-blue-50 p-6 rounded-lg border border-blue-200">
        <h3 className="text-lg font-bold mb-2">Blockchain Provenance</h3>
        <p className="text-sm text-gray-700">
          All records are immutably stored on the Hyperledger Fabric blockchain with cryptographic hashing.
          Each record includes SHA-256 hashes of the payload and calibration data, ensuring tamper-proof audit trails.
          The validation logic enforces data integrity at the smart contract level before committing to the ledger.
        </p>
      </div>
    </div>
  );
};

// Main App Component
const App: React.FC = () => {
  return (
    <Router>
      <div className="min-h-screen bg-gray-100">
        <Navigation />
        <Routes>
          <Route path="/" element={<LiveDashboard />} />
          <Route path="/alerts" element={<AlertsPage />} />
          <Route path="/devices" element={<DevicesPage />} />
          <Route path="/records" element={<RecordsPage />} />
          <Route path="/audit" element={<AuditPage />} />
        </Routes>
      </div>
    </Router>
  );
};

export default App;// React App component
