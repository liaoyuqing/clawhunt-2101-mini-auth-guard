const SENSITIVE_KEYS = ['token', 'access_token', 'refresh_token', 'authorization', 'accessToken', 'refreshToken'];
const MASK = 'Bearer ***';

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEYS.some((candidate) => candidate.toLowerCase() === key.toLowerCase());
}

export function maskSensitive(input: unknown): unknown {
  if (input === null || input === undefined) return input;
  if (Array.isArray(input)) return input.map((item) => maskSensitive(item));
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
      out[key] = isSensitiveKey(key) ? MASK : maskSensitive(value);
    }
    return out;
  }
  if (typeof input === 'string' && /^\s*bearer\s+/i.test(input)) {
    return MASK;
  }
  return input;
}

function emit(level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG', message: string, meta?: unknown): void {
  const fn = level === 'ERROR' ? console.error : level === 'WARN' ? console.warn : console.info;
  if (meta === undefined) {
    fn(`[${level}] ${message}`);
  } else {
    fn(`[${level}] ${message}`, maskSensitive(meta));
  }
}

export const logger = {
  info(message: string, meta?: unknown) { emit('INFO', message, meta); },
  warn(message: string, meta?: unknown) { emit('WARN', message, meta); },
  error(message: string, meta?: unknown) { emit('ERROR', message, meta); },
  debug(message: string, meta?: unknown) { emit('DEBUG', message, meta); },
  maskSensitive,
};
