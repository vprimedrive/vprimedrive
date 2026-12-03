import { PrismaClient } from '@prisma/client';
import { APP_NAME } from '@gist/shared';
import { seed } from '../src/seed/seed';

const prisma = new PrismaClient();
console.log(`Seeding ${APP_NAME} demo data...`);
await seed(prisma);
console.log('Done. Log in with any seed phone, OTP 123456, PIN 111111.');
await prisma.$disconnect();
