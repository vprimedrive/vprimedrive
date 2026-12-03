import 'fastify';
import type { AppContext } from './context';

declare module 'fastify' {
  interface FastifyInstance {
    ctx: AppContext;
    authenticate: (req: FastifyRequest) => Promise<void>;
  }
  interface FastifyRequest {
    auth: { userId: string; sessionId: string };
  }
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; sid: string };
    user: { sub: string; sid: string };
  }
}
