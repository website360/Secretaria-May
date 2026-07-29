import IORedis from "ioredis";
import { env } from "./env";

const globalForRedis = globalThis as unknown as {
  redis?: IORedis;
  redisSub?: IORedis;
};

function create(): IORedis {
  return new IORedis(env().REDIS_URL, {
    maxRetriesPerRequest: null, // exigido pelo BullMQ
    enableReadyCheck: false,
  });
}

/// Conexao para comandos normais e publish.
export function redis(): IORedis {
  if (!globalForRedis.redis) globalForRedis.redis = create();
  return globalForRedis.redis;
}

/// Conexao dedicada a subscribe: uma vez em modo subscriber, o ioredis nao
/// aceita mais comandos comuns na mesma conexao.
export function redisSubscriber(): IORedis {
  if (!globalForRedis.redisSub) globalForRedis.redisSub = create();
  return globalForRedis.redisSub;
}
