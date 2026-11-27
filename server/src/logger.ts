import {
  appendFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const maximumLogSize = 5 * 1024 * 1024;
const retainedLogFiles = 5;

type LogLevel = 'INFO' | 'WARN' | 'ERROR';

export function getLogFilePath(): string {
  const configuredLogDirectory = process.env.GYMFLOW_LOG_DIR?.trim();
  if (configuredLogDirectory) {
    return join(resolve(configuredLogDirectory), 'gymflow-api.log');
  }

  if (process.env.NODE_ENV === 'production') {
    const dataDirectory =
      process.env.GYMFLOW_DATA_DIR?.trim() ||
      (process.env.PROGRAMDATA
        ? join(process.env.PROGRAMDATA, 'GymFlow')
        : join(homedir(), 'AppData', 'Local', 'GymFlow'));
    return join(dataDirectory, 'logs', 'gymflow-api.log');
  }

  return join(process.cwd(), 'logs', 'gymflow-api.log');
}

function redact(value: string): string {
  return value
    .replace(
      /(\b(?:password|pin|token|secret|authorization)\b\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      '$1[REDACTED]',
    )
    .replace(
      /((?:postgres(?:ql)?):\/\/[^:\s/@]+:)[^@\s/]+@/gi,
      '$1[REDACTED]@',
    );
}

function rotateIfNeeded(filePath: string, nextLineBytes: number): void {
  if (!existsSync(filePath)) {
    return;
  }
  if (statSync(filePath).size + nextLineBytes <= maximumLogSize) {
    return;
  }

  for (let index = retainedLogFiles; index >= 1; index -= 1) {
    const source = index === 1 ? filePath : `${filePath}.${index - 1}`;
    const destination = `${filePath}.${index}`;
    if (!existsSync(source)) {
      continue;
    }
    if (existsSync(destination)) {
      rmSync(destination);
    }
    renameSync(source, destination);
  }
}

function writeLog(
  level: LogLevel,
  event: string,
  details: Record<string, unknown>,
): void {
  const filePath = getLogFilePath();
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    event,
    pid: process.pid,
    ...details,
  };
  const line = `${JSON.stringify(entry)}\n`;
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    rotateIfNeeded(filePath, Buffer.byteLength(line, 'utf8'));
    appendFileSync(filePath, line, { encoding: 'utf8' });
  } catch (error) {
    const reason =
      error instanceof Error ? redact(error.message) : String(error);
    process.stderr.write(
      `GymFlow could not write its log file (${filePath}): ${reason}\n`,
    );
    process.stderr.write(line);
  }
}

function errorDetails(error: unknown): Record<string, string> {
  if (error instanceof Error) {
    return {
      errorName: error.name,
      errorMessage: redact(error.message),
      ...(error.stack ? { stack: redact(error.stack) } : {}),
    };
  }
  return { errorMessage: redact(String(error)) };
}

export function logInfo(
  event: string,
  details: Record<string, unknown> = {},
): void {
  writeLog('INFO', event, details);
}

export function logWarn(
  event: string,
  details: Record<string, unknown> = {},
): void {
  writeLog('WARN', event, details);
}

export function logError(
  event: string,
  error: unknown,
  details: Record<string, unknown> = {},
): void {
  writeLog('ERROR', event, { ...details, ...errorDetails(error) });
}

export function installProcessErrorLogging(): void {
  process.on('uncaughtException', (error) => {
    logError('process.uncaught_exception', error);
    process.exit(1);
  });
  process.on('unhandledRejection', (reason) => {
    logError('process.unhandled_rejection', reason);
    process.exit(1);
  });
}
