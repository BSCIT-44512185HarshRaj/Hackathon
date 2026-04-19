const logger = require('./logger');

let client = null;

const connectRedis = async () => {
  try {
    if (!process.env.REDIS_URL) {
      logger.info('Redis URL not configured, skipping Redis connection');
      return null;
    }

    const { createClient } = require('redis');
    client = createClient({ url: process.env.REDIS_URL });

    client.on('error', err => logger.error('Redis error:', err));
    client.on('connect', () => logger.info('Redis connected'));

    await client.connect();
    return client;
  } catch (err) {
    logger.warn('Redis connection failed, running without Redis:', err.message);
    return null;
  }
};

const getRedis = () => client;

module.exports = { connectRedis, getRedis };
