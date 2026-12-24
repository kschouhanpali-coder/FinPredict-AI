import { createApp } from './app.js';
import { logger } from './logger.js';

const { app, config } = createApp();

app.listen(config.port, config.host, () => {
  logger.info(
    { host: config.host, port: config.port, dbPath: config.dbPath },
    `FinPredict AI API listening on http://${config.host}:${config.port}`
  );
});
