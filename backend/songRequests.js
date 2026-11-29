import crypto from 'crypto';

const YOUTUBE_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'youtu.be', 'music.youtube.com']);
const STATUSES = ['pending', 'approved', 'rejected'];

export const getYouTubeVideoId = (input) => {
  let url;
  try {
    url = new URL(String(input).trim());
  } catch {
    return null;
  }
  const hostname = url.hostname.replace(/^www\./, '');
  if (!YOUTUBE_HOSTS.has(hostname)) {
    return null;
  }
  let videoId = null;
  if (hostname === 'youtu.be') {
    videoId = url.pathname.slice(1);
  } else if (url.pathname === '/watch') {
    videoId = url.searchParams.get('v');
  } else {
    const match = url.pathname.match(/^\/(embed|shorts|v)\/([^/?#&]+)/);
    if (match) {
      videoId = match[2];
    }
  }
  return /^[a-zA-Z0-9_-]{11}$/.test(videoId || '') ? videoId : null;
};

export const ensureSongRequestTable = (db) => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS song_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      video_id TEXT NOT NULL UNIQUE,
      url TEXT NOT NULL,
      requested_title TEXT NOT NULL,
      request_count INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'pending',
      title TEXT,
      artist TEXT,
      language TEXT,
      created_at INTEGER NOT NULL,
      reviewed_at INTEGER
    )
  `);
  db.exec('CREATE INDEX IF NOT EXISTS idx_song_requests_status ON song_requests(status)');
};

// called when someone had to type a title because youtube wouldn't give us one
export const recordSongRequest = (db, url, requestedTitle) => {
  const videoId = getYouTubeVideoId(url);
  if (!videoId) {
    return;
  }
  db.prepare(`
    INSERT INTO song_requests (video_id, url, requested_title, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(video_id) DO UPDATE SET request_count = request_count + 1
  `).run(videoId, url, requestedTitle, Date.now());
};

// any video that has ever been requested is one the embedded player can't load
export const isYoutubeOnly = (db, url) => {
  const videoId = getYouTubeVideoId(url);
  if (!videoId) {
    return false;
  }
  return !!db.prepare('SELECT 1 FROM song_requests WHERE video_id = ?').get(videoId);
};

const hashKey = (key) => crypto.createHash('sha256').update(String(key)).digest();

const requireAdminKey = (req, res, next) => {
  const adminKey = process.env.ADMIN_KEY;
  if (!adminKey) {
    return res.status(503).send('ADMIN_KEY is not configured on the server');
  }
  const provided = req.get('X-Admin-Key') || '';
  if (!crypto.timingSafeEqual(hashKey(provided), hashKey(adminKey))) {
    return res.status(403).send('Bad admin key');
  }
  next();
};

const toRequest = (row) => ({
  id: row.id,
  videoId: row.video_id,
  url: row.url,
  requestedTitle: row.requested_title,
  requestCount: row.request_count,
  status: row.status,
  title: row.title,
  artist: row.artist,
  language: row.language,
  createdAt: row.created_at,
  reviewedAt: row.reviewed_at,
});

export const setupSongRequestAdmin = (app, db) => {
  app.get('/admin/song-requests', requireAdminKey, (req, res) => {
    const status = STATUSES.includes(req.query.status) ? req.query.status : 'pending';
    try {
      const rows = db
        .prepare(`
          SELECT * FROM song_requests
          WHERE status = ?
          ORDER BY CASE WHEN status = 'pending' THEN created_at ELSE -reviewed_at END ASC
        `)
        .all(status);
      const languages = db
        .prepare(`
          SELECT DISTINCT language FROM directory_songs
          WHERE language IS NOT NULL
          ORDER BY CASE WHEN language = 'English' THEN 0 ELSE 1 END, language ASC
        `)
        .all()
        .map((r) => r.language);
      const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
      for (const row of db.prepare('SELECT status, COUNT(*) AS count FROM song_requests GROUP BY status').all()) {
        counts[row.status] = row.count;
      }
      res.json({ requests: rows.map(toRequest), languages, counts });
    } catch (e) {
      console.error(e);
      res.status(500).send('Internal Error');
    }
  });

  // approving also works on an approved request, which just edits its directory entry
  app.post('/admin/song-requests/:id/approve', requireAdminKey, (req, res) => {
    const title = (req.body.title || '').trim();
    const artist = (req.body.artist || '').trim();
    const language = (req.body.language || '').trim() || 'English';
    if (!title || !artist) {
      return res.status(400).send('Title and artist are required');
    }
    try {
      const approved = db.transaction(() => {
        const request = db.prepare('SELECT * FROM song_requests WHERE id = ?').get(req.params.id);
        if (!request) {
          return null;
        }
        const link = `https://www.youtube.com/watch?v=${request.video_id}`;
        const existing = db.prepare('SELECT id FROM directory_songs WHERE request_id = ?').get(request.id);
        if (existing) {
          db.prepare('UPDATE directory_songs SET title = ?, artist = ?, language = ?, link = ? WHERE id = ?')
            .run(title, artist, language, link, existing.id);
        } else {
          db.prepare(`
            INSERT INTO directory_songs (title, artist, link, views, channel, language, youtube_only, request_id)
            VALUES (?, ?, ?, NULL, NULL, ?, 1, ?)
          `).run(title, artist, link, language, request.id);
        }
        db.prepare(`
          UPDATE song_requests
          SET status = 'approved', title = ?, artist = ?, language = ?, reviewed_at = ?
          WHERE id = ?
        `).run(title, artist, language, Date.now(), request.id);
        return db.prepare('SELECT * FROM song_requests WHERE id = ?').get(request.id);
      })();
      if (!approved) {
        return res.status(404).send('No request found with that ID');
      }
      res.json(toRequest(approved));
    } catch (e) {
      console.error(e);
      res.status(500).send('Internal Error');
    }
  });

  // rejecting an approved request also pulls it back out of the directory
  app.post('/admin/song-requests/:id/reject', requireAdminKey, (req, res) => {
    try {
      const rejected = db.transaction(() => {
        const result = db
          .prepare(`UPDATE song_requests SET status = 'rejected', reviewed_at = ? WHERE id = ?`)
          .run(Date.now(), req.params.id);
        if (result.changes === 0) {
          return false;
        }
        db.prepare('DELETE FROM directory_songs WHERE request_id = ?').run(req.params.id);
        return true;
      })();
      if (!rejected) {
        return res.status(404).send('No request found with that ID');
      }
      res.send('Request rejected');
    } catch (e) {
      console.error(e);
      res.status(500).send('Internal Error');
    }
  });
};
