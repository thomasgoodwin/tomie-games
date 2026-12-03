import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import Database from 'better-sqlite3';
import dotenv from 'dotenv';
import http from "http";
import { Server } from "socket.io";
import { ensureAuthTables, createAuthMiddleware, setupAuth } from './auth.js';
import { ensureRoomTables, createRoomMiddleware, setupRooms, findRoomByCode, roomChannel } from './rooms.js';
import { ensureUserSongTable, saveToBank, setupUserSongs } from './userSongs.js';
import { ensureDirectoryTable, syncDirectory } from './directorySync.js';
import { dbPath, ensureDbDirectory } from './dbPath.js';
import { setupMonte } from './monte.js';
import { ensureSongRequestTable, recordSongRequest, isYoutubeOnly, setupSongRequestAdmin, getYouTubeVideoId } from './songRequests.js';
import { readFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const server = http.createServer(app);
const port = process.env.PORT || 3000;
const MAX_QUEUE_LENGTH = 200;
const allowedOrigins = (process.env.FRONTEND_URL || "http://localhost:5173")
  .split(",")
  .map((o) => o.trim().replace(/\/$/, ""))
  .filter(Boolean);
const MAX_TITLE_LENGTH = 200;

// Initialize DB
ensureDbDirectory();
const db = new Database(dbPath);
console.log(`Using database at ${dbPath}`);
// enables WAL so reads can carry on during a write, and foreign keys so ON DELETE CASCADE works
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
ensureAuthTables(db);
ensureRoomTables(db);
ensureUserSongTable(db);
ensureSongRequestTable(db);

db.prepare(`
  CREATE TABLE IF NOT EXISTS boards (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    data TEXT NOT NULL
  )
`).run();

// Safety net: scripts/build-karaoke-index.mjs already syncs the directory
// into the database directly, but this covers a fresh clone/deploy where the
// committed database predates the committed karaoke-index.json.
ensureDirectoryTable(db);
const directoryPath = path.join(__dirname, 'karaoke-index.json');
if (existsSync(directoryPath)) {
  const directorySongs = JSON.parse(readFileSync(directoryPath, 'utf8'));
  const currentCount = db.prepare('SELECT COUNT(*) AS count FROM directory_songs WHERE request_id IS NULL').get().count;
  if (currentCount !== directorySongs.length) {
    syncDirectory(db, directorySongs);
    console.log(`Synced ${directorySongs.length} songs into the queue directory.`);
  }
}

app.use(express.json());

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
  allowedHeaders: ["Content-Type", "Authorization", "X-Room-Code"],
  methods: ["GET", "POST", "DELETE", "OPTIONS", "PATCH"],
}));

const limiter = rateLimit({
  windowMs: 60 * 1000,
  // per ip, and a whole party on one wifi shares an ip
  max: 120,
  message: 'Too many requests, please try again later.',
  // search-as-you-type gets its own limiter since it was starving other requests like adding a song
  skip: (req) => req.path === '/directory' || req.path === '/bank',
});
app.use(limiter);

const directoryLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Too many requests, please try again later.',
});

const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
  }
});

io.use((socket, next) => {
  const room = findRoomByCode(db, socket.handshake.auth.roomCode);
  if (!room) {
    return next(new Error("Room not found"));
  }
  socket.data.roomId = room.id;
  next();
});

io.on("connection", (socket) => {
  socket.join(roomChannel({ id: socket.data.roomId }));
});

// public namespace, the room middleware above only guards the default one
setupMonte(io);

const auth = createAuthMiddleware(db);
const rooms = createRoomMiddleware(db);
const { requireRoom } = rooms;

setupAuth(app, db, auth);
setupRooms(app, db, io, auth, rooms);
setupUserSongs(app, db, auth, rooms, directoryLimiter);
setupSongRequestAdmin(app, db, auth);

// blocked songs had a typed title youtube wouldn't give us, so they become song requests and go in the host's bank
app.post('/songs', requireRoom, auth.optionalUser, (req, res) => {
  const { id, url, blocked, fromPaste } = req.body;
  const title = String(req.body.title ?? '').trim().slice(0, MAX_TITLE_LENGTH);
  const language = String(req.body.language ?? '').trim().slice(0, MAX_TITLE_LENGTH) || null;

  if (!id || !title || !url || !getYouTubeVideoId(url)) {
    return res.status(400).send('Bad parameters');
  }

  try {
    const youtubeOnly = db.transaction(() => {
      const { count } = db.prepare('SELECT COUNT(*) AS count FROM songs WHERE room_id = ?').get(req.room.id);
      if (count >= MAX_QUEUE_LENGTH) {
        return null;
      }
      if (blocked) {
        recordSongRequest(db, url, title, language);
        saveToBank(db, req.room.owner_id, { link: url, title, language });
      }
      if (fromPaste && req.user) {
        saveToBank(db, req.user.id, { link: url, title });
      }
      const flagged = isYoutubeOnly(db, url);
      const nextPosition = db
        .prepare('SELECT COALESCE(MAX(position), -1) + 1 AS pos FROM songs WHERE room_id = ?')
        .get(req.room.id).pos;
      db.prepare(
        'INSERT INTO songs (id, room_id, title, url, position, youtube_only) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, req.room.id, title, url, nextPosition, flagged ? 1 : 0);
      return flagged;
    })();

    if (youtubeOnly === null) {
      return res.status(409).send(`The queue is full (${MAX_QUEUE_LENGTH} songs)`);
    }

    io.to(roomChannel(req.room)).emit("queue:updated", {
      type: "song-added",
      song: { id, title, url, youtubeOnly }
    });

    res.send('Track added successfully');
  } catch (e) {
    console.error(e);
    res.status(500).send('Internal Error');
  }
});

// Search the karaoke directory (paginated). The same song is often uploaded
// by several of the scraped channels, so rows are grouped by title+artist;
// each group's "first" variant (lowest id) is what a plain Add uses, and the
// full variant list (one per channel) is included for the frontend's
// per-channel expand.
app.get('/directory', directoryLimiter, requireRoom, (req, res) => {
  const q = (req.query.q || '').trim();
  const languages = (req.query.languages || '').split(',').map((l) => l.trim()).filter(Boolean);
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const pageSize = Math.min(50, Math.max(1, parseInt(req.query.pageSize, 10) || 20));
  const offset = (page - 1) * pageSize;

  const conditions = [];
  const params = [];
  if (q) {
    conditions.push('(title LIKE ? OR artist LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  if (languages.length > 0) {
    conditions.push(`language IN (${languages.map(() => '?').join(',')})`);
    params.push(...languages);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  try {
    const total = db
      .prepare(`SELECT COUNT(*) AS count FROM (SELECT 1 FROM directory_songs ${where} GROUP BY LOWER(RTRIM(title, '. ')), LOWER(artist))`)
      .get(...params).count;

    const groups = db
      .prepare(`
        SELECT g.firstId, g.variantCount, d.title, d.artist, d.link, d.views, d.youtube_only
        FROM (
          SELECT MIN(id) AS firstId, COUNT(*) AS variantCount
          FROM directory_songs ${where}
          GROUP BY LOWER(RTRIM(title, '. ')), LOWER(artist)
        ) g
        JOIN directory_songs d ON d.id = g.firstId
        ORDER BY d.title COLLATE NOCASE ASC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pageSize, offset);

    // Trailing periods vary by scraped channel ("Feel Good Inc" vs "Feel Good
    // Inc."), so the group's own title is normalized the same way as the
    // GROUP BY above before matching variants, or a trailing-period title
    // would only ever match itself and never join its group's other variants.
    const variantsByGroup = db.prepare(`
      SELECT id, title, artist, link, views, channel, youtube_only = 1 AS youtubeOnly
      FROM directory_songs
      WHERE LOWER(RTRIM(title, '. ')) = LOWER(RTRIM(?, '. ')) AND LOWER(artist) = LOWER(?)
      ORDER BY views DESC
    `);
    const results = groups.map((group) => ({
      title: group.title,
      artist: group.artist,
      link: group.link,
      views: group.views,
      youtubeOnly: group.youtube_only === 1,
      variantCount: group.variantCount,
      variants: group.variantCount > 1
        ? variantsByGroup.all(group.title, group.artist).map((v) => ({ ...v, youtubeOnly: v.youtubeOnly === 1 }))
        : undefined,
    }));

    res.json({ results, total, page, pageSize });
  } catch (e) {
    console.error(e);
    res.status(500).send('Internal Error');
  }
});

// Distinct languages actually present in the directory, for the search/random
// language checkboxes. English sorts first since it's the default selection.
app.get('/directory/languages', directoryLimiter, requireRoom, (req, res) => {
  try {
    const rows = db
      .prepare(`
        SELECT DISTINCT language FROM directory_songs
        WHERE language IS NOT NULL
        ORDER BY CASE WHEN language = 'English' THEN 0 ELSE 1 END, language ASC
      `)
      .all();
    res.json(rows.map((r) => r.language));
  } catch (e) {
    console.error(e);
    res.status(500).send('Internal Error');
  }
});

// Each reroll narrows the pool to a smaller top slice by views, so repeated
// rerolls bias toward increasingly well known songs instead of just reshuffling
// the same odds.
const RANDOM_PICK_TOP_PERCENTILES = [20, 10, 5, 2.5, 1.25];

// Pick one random song from the directory, grouped the same way as /directory
// so a group's representative (lowest id) link/title is what gets returned.
app.get('/directory/random', directoryLimiter, requireRoom, (req, res) => {
  try {
    const rerollIndex = Math.min(
      Math.max(parseInt(req.query.reroll, 10) || 0, 0),
      RANDOM_PICK_TOP_PERCENTILES.length - 1
    );
    const topPercent = RANDOM_PICK_TOP_PERCENTILES[rerollIndex];

    const languages = (req.query.languages || '').split(',').map((l) => l.trim()).filter(Boolean);
    const where = languages.length > 0 ? `WHERE language IN (${languages.map(() => '?').join(',')})` : '';

    const groups = db
      .prepare(`
        SELECT g.firstId, g.variantCount, d.views
        FROM (
          SELECT MIN(id) AS firstId, COUNT(*) AS variantCount
          FROM directory_songs ${where}
          GROUP BY LOWER(RTRIM(title, '. ')), LOWER(artist)
        ) g
        JOIN directory_songs d ON d.id = g.firstId
        ORDER BY d.views DESC
      `)
      .all(...languages);

    if (groups.length === 0) {
      return res.status(404).send('Directory is empty');
    }

    const poolSize = Math.max(1, Math.ceil(groups.length * (topPercent / 100)));
    const pool = groups.slice(0, poolSize);
    const picked = pool[Math.floor(Math.random() * pool.length)];

    const song = db
      .prepare('SELECT title, artist, link, views, youtube_only FROM directory_songs WHERE id = ?')
      .get(picked.firstId);

    res.json({
      title: song.title,
      artist: song.artist,
      link: song.link,
      views: song.views,
      youtubeOnly: song.youtube_only === 1,
      variantCount: picked.variantCount,
    });
  } catch (e) {
    console.error(e);
    res.status(500).send('Internal Error');
  }
});

// Get the queue
app.get('/songs', requireRoom, (req, res) => {
  try {
    const songs = db
      .prepare('SELECT id, title, url, position, youtube_only FROM songs WHERE room_id = ? ORDER BY position ASC')
      .all(req.room.id);
    res.json(songs.map(({ youtube_only, ...song }) => ({ ...song, youtubeOnly: youtube_only === 1 })));
  } catch (e) {
    console.error(e);
    res.status(500).send('Internal Error');
  }
});

// indexes are list indexes like arrayMove on the client, not positions, since deletes leave gaps
app.patch('/songs', requireRoom, (req, res) => {
  const { currentIndex, newIndex } = req.body;

  if (currentIndex === newIndex) {
    return res.send('No change');
  }

  try {
    const moved = db.transaction(() => {
      const ids = db
        .prepare('SELECT id FROM songs WHERE room_id = ? ORDER BY position ASC')
        .all(req.room.id)
        .map((row) => row.id);
      if (!Number.isInteger(currentIndex) || !Number.isInteger(newIndex)
        || currentIndex < 0 || newIndex < 0 || currentIndex >= ids.length || newIndex >= ids.length) {
        return false;
      }
      const [song] = ids.splice(currentIndex, 1);
      ids.splice(newIndex, 0, song);
      // two passes so the UNIQUE(room_id, position) constraint never sees a clash
      const setPosition = db.prepare('UPDATE songs SET position = ? WHERE id = ?');
      ids.forEach((id, i) => setPosition.run(-(i + 1), id));
      ids.forEach((id, i) => setPosition.run(i, id));
      return true;
    })();
    if (!moved) {
      return res.status(400).send('Bad parameters');
    }

    io.to(roomChannel(req.room)).emit("queue:updated", {
      type: "queue-reordered",
      currentIndex,
      newIndex 
    });

    res.send('Queue updated');
  } catch (e) {
    console.error(e);
    res.status(500).send('Internal Error');
  }
});

// Previously played songs, one row per url with its latest title and play count
app.get('/songs/history', requireRoom, (req, res) => {
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
  try {
    const history = db
      .prepare(`
        SELECT h.url, h.title, g.lastPlayed, g.playCount
        FROM (
          SELECT url, MAX(id) AS lastId, MAX(played_at) AS lastPlayed, COUNT(*) AS playCount
          FROM song_history
          WHERE room_id = ?
          GROUP BY url
        ) g
        JOIN song_history h ON h.id = g.lastId
        ORDER BY g.lastPlayed DESC
        LIMIT ?
      `)
      .all(req.room.id, limit);
    res.json(history);
  } catch (e) {
    console.error(e);
    res.status(500).send('Internal Error');
  }
});

// Remove a song by ID. Pass ?played=1 when the song finished or was skipped
// by the player so it gets recorded in the history.
app.delete('/songs/:id', requireRoom, (req, res) => {
  const songId = req.params.id;
  const played = req.query.played === '1';
  try {
    const removed = db.transaction(() => {
      const song = db.prepare('SELECT title, url FROM songs WHERE id = ? AND room_id = ?').get(songId, req.room.id);
      if (!song) {
        return false;
      }
      if (played) {
        db.prepare(
          'INSERT INTO song_history (room_id, title, url, played_at) VALUES (?, ?, ?, ?)'
        ).run(req.room.id, song.title, song.url, Date.now());
      }
      db.prepare('DELETE FROM songs WHERE id = ?').run(songId);
      return true;
    })();
    if (!removed) {
      return res.status(404).send('No song found with that ID');
    }
    io.to(roomChannel(req.room)).emit("queue:updated", {
      type: "song-removed",
      id: songId
    });
    res.send('Track removed successfully');
  } catch (e) {
    console.error(e);
    res.status(500).send('Internal Error');
  }
});

// Clear all songs
app.delete('/songs', requireRoom, auth.requireUser, rooms.requireRoomOwner, (req, res) => {
  try {
    db.prepare('DELETE FROM songs WHERE room_id = ?').run(req.room.id);
    io.to(roomChannel(req.room)).emit("queue:updated", {
      type: "all-songs-removed"
    });
    res.send('All tracks cleared');
  } catch (e) {
    console.error(e);
    res.status(500).send('Internal Error');
  }
});

// Boards (no secret required — public game content)
app.get('/boards', (req, res) => {
  const boards = db.prepare('SELECT id, name FROM boards ORDER BY rowid DESC').all();
  res.json(boards);
});

app.get('/boards/:id', (req, res) => {
  const board = db.prepare('SELECT * FROM boards WHERE id = ?').get(req.params.id);
  if (!board) return res.status(404).send('Not found');
  res.json({ ...board, data: JSON.parse(board.data) });
});

app.post('/boards', (req, res) => {
  const { id, name, data } = req.body;
  if (!id || !name || !data) return res.status(400).send('Bad parameters');
  db.prepare('INSERT OR REPLACE INTO boards (id, name, data) VALUES (?, ?, ?)').run(id, name, JSON.stringify(data));
  res.json({ id, name });
});

app.delete('/boards/:id', (req, res) => {
  db.prepare('DELETE FROM boards WHERE id = ?').run(req.params.id);
  res.send('Deleted');
});

server.listen(port, () => {
  console.log(`Server running on port ${port}`);
});