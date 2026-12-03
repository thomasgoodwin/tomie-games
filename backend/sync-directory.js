#!/usr/bin/env node
// Loads backend/karaoke-index.json into backend/mydatabase.db. Invoked
// directly by scripts/build-karaoke-index.mjs after a rescrape so the
// database is up to date immediately, not just on the backend's next
// restart.
//
// Usage: node sync-directory.js   (run from the backend/ directory)

import 'dotenv/config';
import Database from 'better-sqlite3';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { syncDirectory } from './directorySync.js';
import { dbPath, ensureDbDirectory } from './dbPath.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const songs = JSON.parse(readFileSync(path.join(__dirname, 'karaoke-index.json'), 'utf8'));
ensureDbDirectory();
const db = new Database(dbPath);
syncDirectory(db, songs);
db.close();

console.log(`Synced ${songs.length} songs into ${dbPath}`);
