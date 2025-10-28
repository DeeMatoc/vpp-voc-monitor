# Setup Instructions

## You've created the project structure!

### Next Steps:

1. **Copy Full Code from Artifacts**
   - Open the Claude conversation
   - For each artifact, copy the FULL content to the corresponding file:
     * Chaincode → `fabric/chaincode/src/voc-monitoring.ts`
     * API Service → `services/api/src/index.ts`
     * React Dashboard → `web/src/App.tsx`
     * Edge Agent → `edge-pi/src/main.py`
     * Docker Compose → `docker-compose.yaml`
     * Documentation → `docs/*.md`
     * Scripts → `scripts/*.sh`
     * CI/CD → `.github/workflows/ci.yml`

2. **Install Dependencies**
   ```bash
   # Chaincode
   cd fabric/chaincode && npm install
   
   # API
   cd ../../services/api && npm install
   
   # Dashboard
   cd ../../web && npm install
   
   # Edge Agent
   cd ../edge-pi && pip install -r requirements.txt
   ```

3. **Download Fabric Binaries**
   ```bash
   curl -sSL https://bit.ly/2ysbOFE | bash -s -- 2.5.4 1.5.7
   export PATH=$PWD/bin:$PATH
   ```

4. **Start the System**
   ```bash
   ./scripts/start-local.sh
   ```

5. **Access Services**
   - Dashboard: http://localhost:3000
   - API: http://localhost:3001
   - Prometheus: http://localhost:9091
   - Grafana: http://localhost:3002

## File Mapping

| Artifact Name | File Location |
|---------------|---------------|
| README.md | `./README.md` |
| chaincode_main | `fabric/chaincode/src/voc-monitoring.ts` |
| edge_agent_main | `edge-pi/src/main.py` |
| api_service | `services/api/src/index.ts` |
| react_dashboard | `web/src/App.tsx` |
| architecture_doc | `docs/ARCHITECTURE.md` |
| deployment_doc | `docs/DEPLOYMENT.md` |
| testing_doc | `docs/TESTING.md` |
| docker_compose | `docker-compose.yaml` |
| start_local_script | `scripts/start-local.sh` |
| github_guide | `docs/GITHUB_SETUP.md` |

## Need Help?

See the full documentation in the `docs/` directory.
