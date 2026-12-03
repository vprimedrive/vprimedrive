// Test environment: separate database, rate limits off, deterministic secrets.
try { process.loadEnvFile(new URL('../.env', import.meta.url).pathname); } catch { /* CI has no .env */ }
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://gist:gist@localhost:5432/gist_test';
process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-0123456789abcdef0123456789';
process.env.OTP_PEPPER ??= 'test-pepper';
process.env.RATE_LIMIT_ENABLED = 'false';
process.env.REDIS_URL = '';
