import 'dotenv/config';
import path from 'node:path';
import { z } from 'zod';
import dotenv from 'dotenv';

// Load root .env if present (monorepo convenience) without overriding explicit env vars
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const boolFromEnv = (def: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => {
      if (v === undefined || v === '') return def;
      return v.toLowerCase() === 'true' || v === '1';
    });

const REQUIRED_PROD_ENV_VARS = [
  'DATABASE_URL',
  'REDIS_URL',
  'JWT_ACCESS_SECRET',
  'JWT_REFRESH_SECRET',
  'ENCRYPTION_KEY',
] as const;

const DEV_ONLY_DEFAULTS: Record<(typeof REQUIRED_PROD_ENV_VARS)[number], string> = {
  DATABASE_URL: 'postgresql://sentinel:sentinel_dev_change_me@127.0.0.1:5435/sentinel?schema=public',
  REDIS_URL: 'redis://:sentinel_redis_dev@127.0.0.1:6381',
  JWT_ACCESS_SECRET: 'dev-only-access-secret-change-in-production-000000000000',
  JWT_REFRESH_SECRET: 'dev-only-refresh-secret-change-in-production-000000000000',
  ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
};

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().default('SENTINEL'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  API_URL: z.string().url().default('http://localhost:4000'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY: boolFromEnv(false),

  DATABASE_URL: z.string().min(1),
  ENABLE_RLS_CONTEXT: boolFromEnv(true),

  REDIS_URL: z.string().min(1),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'ENCRYPTION_KEY must be 64 hex chars (32 bytes)'),
  COOKIE_SECURE: boolFromEnv(false),
  COOKIE_DOMAIN: z.string().optional().default(''),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),

  // Scanner safety controls
  SCANNER_KILL_SWITCH: boolFromEnv(false),
  SCANNER_ALLOW_LOCAL_DEMO_TARGET: boolFromEnv(false),
  // TODO: RE-ENABLE BEFORE PRODUCTION — strictly false in production; only relaxes local demo host checks in development.
  TEMP_LOCAL_TESTING_MODE: boolFromEnv(false),
  SCANNER_DEMO_TARGET_HOST: z.string().default('127.0.0.1:4100'),
  SCANNER_USER_AGENT: z.string().default('LaunchPixel-Sentinel/1.0 (+https://launchpixel.example/sentinel-scanner)'),
  SCANNER_HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(10000),
  SCANNER_MAX_REDIRECTS: z.coerce.number().int().min(0).max(10).default(5),
  SCANNER_MAX_RESPONSE_BYTES: z.coerce.number().int().min(1024).max(20_000_000).default(5_242_880),
  SCANNER_MAX_PAGES_PER_SCAN: z.coerce.number().int().min(1).max(20).default(5),
  SCANNER_PER_DOMAIN_MIN_INTERVAL_MS: z.coerce.number().int().min(500).max(60000).default(2000),
  SCANNER_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(4),
  SCANNER_PROBE_REGION: z.string().default('primary-local'),
  SCANNER_SECONDARY_PROBE_URL: z.string().optional().default(''),
  PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: z.string().optional().default(''),
  PLAYWRIGHT_ENABLED: boolFromEnv(true),

  // Object storage
  STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
  LOCAL_STORAGE_DIR: z.string().default('./.storage/evidence'),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('sentinel-evidence-private'),
  S3_ACCESS_KEY_ID: z.string().optional().default(''),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
  S3_FORCE_PATH_STYLE: boolFromEnv(true),
  EVIDENCE_DEFAULT_RETENTION_DAYS: z.coerce.number().int().min(30).max(3650).default(365),

  // Blockchain (Polygon Amoy testnet)
  BLOCKCHAIN_ENABLED: boolFromEnv(false),
  BLOCKCHAIN_NETWORK: z.string().default('polygon-amoy'),
  BLOCKCHAIN_CHAIN_ID: z.coerce.number().int().default(80002),
  BLOCKCHAIN_RPC_URL: z.string().optional().default('https://rpc-amoy.polygon.technology'),
  BLOCKCHAIN_CONTRACT_ADDRESS: z.string().optional().default(''),
  BLOCKCHAIN_PUBLISHER_PRIVATE_KEY: z.string().optional().default(''),
  BLOCKCHAIN_EXPLORER_BASE_URL: z.string().default('https://amoy.polygonscan.com/tx/'),

  // External integrations (optional)
  PAGESPEED_API_KEY: z.string().optional().default(''),
  GOOGLE_OAUTH_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_OAUTH_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_OAUTH_REDIRECT_URI: z.string().optional().default('http://localhost:4000/api/analytics/oauth/callback'),
  GSC_OAUTH_REDIRECT_URI: z.string().optional().default('http://localhost:4000/api/search-console/oauth/callback'),

  // Email / SMTP (optional)
  SMTP_ENABLED: boolFromEnv(false),
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: boolFromEnv(false),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().default('LaunchPixel SENTINEL <sentinel@launchpixel.example>'),

  // Outgoing Webhook alerting (optional; supports Slack/Teams/custom signed endpoints)
  WEBHOOK_ENABLED: boolFromEnv(false),
  WEBHOOK_URL: z.string().optional().default(''),
  WEBHOOK_SECRET: z.string().optional().default(''),

  // Safe non-destructive exposed-file probe toggle (only runs on verified authorized sites)
  SCANNER_CHECK_EXPOSED_FILES: boolFromEnv(true),
});

const effectiveEnv: Record<string, string | undefined> = { ...process.env };
const isProduction = effectiveEnv.NODE_ENV === 'production';

if (isProduction) {
  const missing = REQUIRED_PROD_ENV_VARS.filter((key) => !effectiveEnv[key]?.trim());
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s) in production: ${missing.join(', ')}. ` +
        'Refusing to start with fallback defaults.'
    );
  }
} else {
  for (const key of REQUIRED_PROD_ENV_VARS) {
    if (!effectiveEnv[key]?.trim()) {
      effectiveEnv[key] = DEV_ONLY_DEFAULTS[key];
    }
  }
}

const parsed = envSchema.safeParse(effectiveEnv);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

if (env.NODE_ENV === 'production') {
  if (
    env.JWT_ACCESS_SECRET === DEV_ONLY_DEFAULTS.JWT_ACCESS_SECRET ||
    env.JWT_REFRESH_SECRET === DEV_ONLY_DEFAULTS.JWT_REFRESH_SECRET ||
    env.JWT_ACCESS_SECRET.startsWith('dev-only') ||
    env.JWT_REFRESH_SECRET.startsWith('dev-only')
  ) {
    throw new Error('Production requires explicit JWT_ACCESS_SECRET and JWT_REFRESH_SECRET');
  }
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error('Production requires distinct JWT_ACCESS_SECRET and JWT_REFRESH_SECRET');
  }
  if (env.ENCRYPTION_KEY.toLowerCase() === DEV_ONLY_DEFAULTS.ENCRYPTION_KEY) {
    throw new Error('Production requires an explicit random ENCRYPTION_KEY');
  }
  if (env.DATABASE_URL === DEV_ONLY_DEFAULTS.DATABASE_URL || env.DATABASE_URL.includes('sentinel_dev_change_me')) {
    throw new Error('Production requires replacing the default development DATABASE_URL password');
  }
  if (env.REDIS_URL === DEV_ONLY_DEFAULTS.REDIS_URL || env.REDIS_URL.includes('sentinel_redis_dev')) {
    throw new Error('Production requires replacing the default development REDIS_URL password');
  }
  if (env.SCANNER_ALLOW_LOCAL_DEMO_TARGET) {
    throw new Error('SCANNER_ALLOW_LOCAL_DEMO_TARGET must NEVER be enabled in production');
  }
  if (env.TEMP_LOCAL_TESTING_MODE) {
    throw new Error('TEMP_LOCAL_TESTING_MODE must NEVER be enabled in production');
  }
  if (!env.COOKIE_SECURE) {
    throw new Error('Production requires HTTPS and COOKIE_SECURE=true');
  }
}

export const corsOrigins = env.CORS_ORIGINS.split(',')
  .map((o) => o.trim())
  .filter(Boolean);
