import { buildApp } from './app';
import { APP_NAME } from '@gist/shared';

const app = await buildApp();
const { PORT, HOST } = app.ctx.config;
await app.listen({ port: PORT, host: HOST });
app.log.info(`${APP_NAME} API listening on http://${HOST}:${PORT} (provider: ${app.ctx.config.PAYMENT_PROVIDER}, TEST MODE: no real money moves)`);

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, async () => {
    await app.close();
    await app.ctx.prisma.$disconnect();
    process.exit(0);
  });
}
