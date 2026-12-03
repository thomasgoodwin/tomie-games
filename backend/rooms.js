import crypto from 'crypto';

// no 0/o, 1/l/i so codes are easy to read off a screen or type in
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const CODE_LENGTH = 8;

const hashClientId = (clientId) => crypto.createHash('sha256').update(String(clientId)).digest('hex');

const generateCode = () => {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  }
  return code;
};

const hasColumn = (db, table, column) => db
  .prepare(`PRAGMA table_info(${table})`)
  .all()
  .some((c) => c.name === column);

export const ensureRoomTables = (db) => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      code TEXT NOT NULL UNIQUE,
      player_token_hash TEXT,
      created_at INTEGER NOT NULL
    )
  `);

  // the old queue's UNIQUE(position) can't be altered in place, and queued songs are temporary, so it's dropped
  const songsExists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'songs'").get();
  if (songsExists && !hasColumn(db, 'songs', 'room_id')) {
    db.exec('DROP TABLE songs');
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS songs (
      id TEXT PRIMARY KEY,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      position INTEGER NOT NULL,
      youtube_only INTEGER NOT NULL DEFAULT 0,
      UNIQUE(room_id, position)
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS song_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      played_at INTEGER NOT NULL
    )
  `);
  // rows from before rooms existed keep a NULL room until a site admin claims them
  if (!hasColumn(db, 'song_history', 'room_id')) {
    db.exec('ALTER TABLE song_history ADD COLUMN room_id INTEGER REFERENCES rooms(id) ON DELETE CASCADE');
  }
  db.exec('CREATE INDEX IF NOT EXISTS song_history_url ON song_history (url)');
  db.exec('CREATE INDEX IF NOT EXISTS song_history_room ON song_history (room_id, url)');

  // replaced by rooms.player_token_hash
  db.exec('DROP TABLE IF EXISTS admins');
};

export const toRoom = (room) => ({ code: room.code });

export const getOrCreateRoom = (db, user, { claimLegacyHistory = false } = {}) => {
  const existing = db.prepare('SELECT * FROM rooms WHERE owner_id = ?').get(user.id);
  if (existing) {
    return existing;
  }
  return db.transaction(() => {
    let code = generateCode();
    while (db.prepare('SELECT 1 FROM rooms WHERE code = ?').get(code)) {
      code = generateCode();
    }
    const { lastInsertRowid } = db
      .prepare('INSERT INTO rooms (owner_id, code, created_at) VALUES (?, ?, ?)')
      .run(user.id, code, Date.now());
    if (claimLegacyHistory) {
      db.prepare('UPDATE song_history SET room_id = ? WHERE room_id IS NULL').run(lastInsertRowid);
    }
    return db.prepare('SELECT * FROM rooms WHERE id = ?').get(lastInsertRowid);
  })();
};

export const findRoomByCode = (db, code) => {
  if (!code) {
    return null;
  }
  return db.prepare('SELECT * FROM rooms WHERE code = ?').get(String(code).trim().toLowerCase()) || null;
};

export const roomChannel = (room) => `room:${room.id}`;

export const createRoomMiddleware = (db) => {
  const requireRoom = (req, res, next) => {
    const room = findRoomByCode(db, req.get('X-Room-Code'));
    if (!room) {
      return res.status(404).send('Room not found');
    }
    req.room = room;
    next();
  };

  // must run after requireUser and requireRoom
  const requireRoomOwner = (req, res, next) => {
    if (req.room.owner_id !== req.user.id) {
      return res.status(403).send('Only the room owner can do that');
    }
    next();
  };

  return { requireRoom, requireRoomOwner };
};

export const setupRooms = (app, db, io, auth, rooms) => {
  app.get('/room', rooms.requireRoom, auth.optionalUser, (req, res) => {
    const owner = db.prepare('SELECT name FROM users WHERE id = ?').get(req.room.owner_id);
    const clientId = req.query.clientId;
    res.json({
      code: req.room.code,
      ownerName: owner?.name || null,
      isOwner: !!req.user && req.user.id === req.room.owner_id,
      playerActive: !!req.room.player_token_hash,
      isPlayer: !!clientId && req.room.player_token_hash === hashClientId(clientId),
    });
  });

  app.post('/room/player', rooms.requireRoom, auth.requireUser, rooms.requireRoomOwner, (req, res) => {
    const { clientId } = req.body;
    if (!clientId) {
      return res.status(400).send('Bad parameters');
    }
    db.prepare('UPDATE rooms SET player_token_hash = ? WHERE id = ?').run(hashClientId(clientId), req.room.id);
    // clients refetch /room to learn if they are the player, so the claiming device's id is never broadcast
    io.to(roomChannel(req.room)).emit('queue:updated', { type: 'admin-changed' });
    res.send('Player claimed');
  });

  app.post('/rooms/mine/reset-code', auth.requireUser, (req, res) => {
    try {
      const room = getOrCreateRoom(db, req.user);
      let code = generateCode();
      while (db.prepare('SELECT 1 FROM rooms WHERE code = ?').get(code)) {
        code = generateCode();
      }
      db.prepare('UPDATE rooms SET code = ? WHERE id = ?').run(code, room.id);
      io.to(roomChannel(room)).emit('queue:updated', { type: 'room-closed' });
      io.in(roomChannel(room)).disconnectSockets(true);
      res.json({ code });
    } catch (e) {
      console.error(e);
      res.status(500).send('Internal Error');
    }
  });
};
