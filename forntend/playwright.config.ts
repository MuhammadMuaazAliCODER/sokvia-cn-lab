import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  globalSetup: './tests/e2e/global-setup.ts',
  globalTeardown: './tests/e2e/global-teardown.ts',
  use: { baseURL: 'http://127.0.0.1:5274', trace: 'on-first-retry' },
  webServer: [
    {
      command: `ENVIRONMENT=test MONGODB_DATABASE=sokvia_e2e MONGODB_TIMEOUT_MS=30000 TCP_PORT=8767 CALL_RING_TIMEOUT_SECONDS=10 CORS_ORIGINS='["http://127.0.0.1:5274"]' .venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8010`,
      cwd: '../backend',
      url: 'http://127.0.0.1:8010/health',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `VITE_API_BASE_URL=http://127.0.0.1:8010/api/v1 VITE_WS_URL=ws://127.0.0.1:8010/ws ${process.execPath} node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5274`,
      url: 'http://127.0.0.1:5274',
      reuseExistingServer: false,
      timeout: 30_000,
    },
  ],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } } }],
});
