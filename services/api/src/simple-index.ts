// Simplified API service for testing without Fabric
import express, { Express, Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

const app: Express = express();

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json());
app.use(morgan('combined'));

// Health check
app.get('/health', (req: Request, res: Response) => {
  res.json({ 
    status: 'healthy', 
    timestamp: new Date().toISOString(),
    message: 'VOC Monitoring API - Simplified Mode'
  });
});

// Mock endpoints for testing
app.get('/api/v1/records', (req: Request, res: Response) => {
  res.json([
    {
      recordId: 'test-001',
      deviceId: 'test-device',
      timestamp: new Date().toISOString(),
      sensors: {
        voc_ppb: 1500,
        resinTemp_C: 25.0,
        ambientTemp_C: 22.0,
        ambientRH_pct: 45.0
      },
      validation: {
        status: 'VALID',
        reasons: [],
        alertRaised: false
      }
    }
  ]);
});

app.get('/api/v1/stats', (req: Request, res: Response) => {
  res.json({
    count: 1,
    minVOC: 1500,
    maxVOC: 1500,
    meanVOC: 1500,
    minTemp: 25.0,
    maxTemp: 25.0,
    meanTemp: 25.0,
    correlations: {
      exposureVOC: 0.5,
      intensityVOC: 0.3
    }
  });
});

app.get('/api/v1/alerts', (req: Request, res: Response) => {
  res.json([]);
});

// Start server
const port = process.env.PORT || 3001;
app.listen(port, () => {
  console.log(`🚀 VOC Monitoring API running on port ${port}`);
  console.log(`📊 Health check: http://localhost:${port}/health`);
  console.log(`📈 Records: http://localhost:${port}/api/v1/records`);
});

