import { getYouTubeVideoId } from './songRequests.js';

const MAX_BANK_SIZE = 2000;
const MAX_TEXT_LENGTH = 200;
const BANK_SEARCH_LIMIT = 200;

const cleanText = (value) => String(value ?? '').trim().slice(0, MAX_TEXT_LENGTH);

export const ensureUserSongTable = (db) => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_songs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      video_id TEXT NOT NULL,
      link TEXT NOT NULL,
      title TEXT NOT NULL,
      artist TEXT,
      language TEXT,
      created_at INTEGER NOT NULL,
      UNIQUE(user_id, video_id)
    )
  `);
  const columns = db.prepare('PRAGMA table_info(user_songs)').all().map((c) => c.name);
  if (!columns.includes('language')) {
    db.exec('ALTER TABLE user_songs ADD COLUMN language TEXT');
  }
};

const toUserSong = (row) => ({
  id: row.id,
  videoId: row.video_id,
  link: row.link,
  title: row.title,
  artist: row.artist,
  language: row.language,
  createdAt: row.created_at,
});

// returns { song, created }, or null when the link or title is unusable or the bank is full
export const saveToBank = (db, userId, { link, title, artist, language }) => {
  const videoId = getYouTubeVideoId(link);
  const cleanTitle = cleanText(title);
  if (!videoId || !cleanTitle) {
    return null;
  }
  const existing = db.prepare('SELECT * FROM user_songs WHERE user_id = ? AND video_id = ?').get(userId, videoId);
  if (existing) {
    return { song: toUserSong(existing), created: false };
  }
  const count = db.prepare('SELECT COUNT(*) AS count FROM user_songs WHERE user_id = ?').get(userId).count;
  if (count >= MAX_BANK_SIZE) {
    return null;
  }
  const { lastInsertRowid } = db.prepare(`
    INSERT INTO user_songs (user_id, video_id, link, title, artist, language, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(userId, videoId, `https://www.youtube.com/watch?v=${videoId}`, cleanTitle, cleanText(artist) || null, cleanText(language) || null, Date.now());
  return { song: toUserSong(db.prepare('SELECT * FROM user_songs WHERE id = ?').get(lastInsertRowid)), created: true };
};

const searchBank = (db, userId, q) => {
  if (q) {
    return db.prepare(`
      SELECT * FROM user_songs
      WHERE user_id = ? AND (title LIKE ? OR artist LIKE ?)
      ORDER BY title COLLATE NOCASE ASC
      LIMIT ?
    `).all(userId, `%${q}%`, `%${q}%`, BANK_SEARCH_LIMIT);
  }
  return db.prepare(`
    SELECT * FROM user_songs
    WHERE user_id = ?
    ORDER BY title COLLATE NOCASE ASC
    LIMIT ?
  `).all(userId, BANK_SEARCH_LIMIT);
};

export const setupUserSongs = (app, db, auth, rooms, bankLimiter) => {
  app.get('/me/songs', auth.requireUser, (req, res) => {
    try {
      const rows = db
        .prepare('SELECT * FROM user_songs WHERE user_id = ? ORDER BY title COLLATE NOCASE ASC')
        .all(req.user.id);
      res.json(rows.map(toUserSong));
    } catch (e) {
      console.error(e);
      res.status(500).send('Internal Error');
    }
  });

  app.post('/me/songs', auth.requireUser, (req, res) => {
    try {
      const result = saveToBank(db, req.user.id, req.body);
      if (!result) {
        return res.status(400).send(`Needs a YouTube link and a title, and a bank holds at most ${MAX_BANK_SIZE} songs`);
      }
      res.status(result.created ? 201 : 200).json(result.song);
    } catch (e) {
      console.error(e);
      res.status(500).send('Internal Error');
    }
  });

  app.patch('/me/songs/:id', auth.requireUser, (req, res) => {
    const title = cleanText(req.body.title);
    if (!title) {
      return res.status(400).send('Title is required');
    }
    try {
      const result = db
        .prepare('UPDATE user_songs SET title = ?, artist = ? WHERE id = ? AND user_id = ?')
        .run(title, cleanText(req.body.artist) || null, req.params.id, req.user.id);
      if (result.changes === 0) {
        return res.status(404).send('No song found with that ID');
      }
      res.json(toUserSong(db.prepare('SELECT * FROM user_songs WHERE id = ?').get(req.params.id)));
    } catch (e) {
      console.error(e);
      res.status(500).send('Internal Error');
    }
  });

  app.delete('/me/songs/:id', auth.requireUser, (req, res) => {
    try {
      const result = db
        .prepare('DELETE FROM user_songs WHERE id = ? AND user_id = ?')
        .run(req.params.id, req.user.id);
      if (result.changes === 0) {
        return res.status(404).send('No song found with that ID');
      }
      res.send('Song removed');
    } catch (e) {
      console.error(e);
      res.status(500).send('Internal Error');
    }
  });

  app.get('/bank', bankLimiter, rooms.requireRoom, auth.optionalUser, (req, res) => {
    const q = (req.query.q || '').trim();
    try {
      const owner = db.prepare('SELECT name FROM users WHERE id = ?').get(req.room.owner_id);
      const host = searchBank(db, req.room.owner_id, q).map(toUserSong);
      let mine = null;
      if (req.user && req.user.id !== req.room.owner_id) {
        const hostIds = new Set(host.map((s) => s.videoId));
        mine = searchBank(db, req.user.id, q).map(toUserSong).filter((s) => !hostIds.has(s.videoId));
      }
      res.json({ hostName: owner?.name || null, host, mine });
    } catch (e) {
      console.error(e);
      res.status(500).send('Internal Error');
    }
  });
};
