import {
  getLogFilePath,
  installProcessErrorLogging,
  logError,
} from './logger.js';

installProcessErrorLogging();

try {
  const { start } = await import('./index.js');
  await start();
} catch (error) {
  logError('api.startup_failed', error);
  console.error(
    `GymFlow API failed to start. See ${getLogFilePath()} for details.`,
  );
  process.exit(1);
}
