import { execSync } from 'node:child_process';

export default function setup() {
  try { process.loadEnvFile(new URL('../.env', import.meta.url).pathname); } catch { /* CI */ }
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://gist:gist@localhost:5432/gist_test';
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });
}
