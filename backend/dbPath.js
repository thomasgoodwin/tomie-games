import { mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const dbPath = process.env.DB_PATH || path.join(__dirname, 'mydatabase.db');

export const ensureDbDirectory = () => {
  mkdirSync(path.dirname(dbPath), { recursive: true });
};
