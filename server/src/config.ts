import dotenv from 'dotenv';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');
dotenv.config({ path: path.join(REPO_ROOT, '.env') });

export interface AppConfig {
  host: string;
  port: number;
  dbPath: string;
  defaultCurrency: string;
  maxUploadMb: number;
  groqApiKey: string;
  groqModel: string;
}

export function loadConfig(): AppConfig {
  const configuredDbPath = process.env.DB_PATH?.trim();
  const dbPath = configuredDbPath
    ? path.isAbsolute(configuredDbPath)
      ? configuredDbPath
      : path.resolve(REPO_ROOT, configuredDbPath)
    : path.join(REPO_ROOT, 'data', 'spendwise.db');

  return {
    host: process.env.HOST || '127.0.0.1',
    port: Number(process.env.PORT || 4000),
    dbPath,
    defaultCurrency: 'INR',
    maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 10),
    groqApiKey: (process.env.GROQ_API_KEY || '').trim(),
    groqModel: (process.env.GROQ_MODEL || 'openai/gpt-oss-120b').trim(),
  };
}
