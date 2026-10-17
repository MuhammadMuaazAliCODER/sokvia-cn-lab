import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

export default function globalTeardown() {
  const backend = resolve(process.cwd(), '../backend');
  execFileSync(resolve(backend, '.venv/bin/python'), ['scripts/manage_e2e_data.py', 'cleanup'], {
    cwd: backend,
    env: { ...process.env, ENVIRONMENT: 'test', MONGODB_DATABASE: 'sokvia_e2e', MONGODB_TIMEOUT_MS: '30000', TCP_PORT: '8767' },
    stdio: 'inherit',
  });
}
