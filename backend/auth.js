import crypto from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import { getOrCreateRoom, toRoom } from './rooms.js';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const googleClient = new OAuth2Client();

export const hashToken = (token) => {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
};

const adminEmails = () => (process.env.ADMIN_EMAILS || '')
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

export const isSiteAdmin = (user) => !!user && adminEmails().includes(user.email.toLowerCase());

export const toUser = (user) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  picture: user.picture,
  isAdmin: isSiteAdmin(user),
});

export const ensureAuthTables = (db) => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      google_sub TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL,
      name TEXT,
      picture TEXT,
      created_at INTEGER NOT NULL
    )
  `);
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    )
  `);
  db.exec('CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)');
};

const bearerToken = (req) => {
  const header = req.get('Authorization') || '';
  const match = header.match(/^Bearer (.+)$/);
  return match ? match[1] : null;
};

export const createAuthMiddleware = (db) => {
  const findUser = db.prepare(`
    SELECT u.* FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `);

  const optionalUser = (req, res, next) => {
    const token = bearerToken(req);
    req.user = token ? findUser.get(hashToken(token), Date.now()) || null : null;
    next();
  };

  const requireUser = (req, res, next) => {
    optionalUser(req, res, () => {
      if (!req.user) {
        return res.status(401).send('Sign in required');
      }
      next();
    });
  };

  const requireSiteAdmin = (req, res, next) => {
    requireUser(req, res, () => {
      if (!isSiteAdmin(req.user)) {
        return res.status(403).send('Not an admin');
      }
      next();
    });
  };

  return { optionalUser, requireUser, requireSiteAdmin };
};

export const setupAuth = (app, db, auth) => {
  app.post('/auth/google', async (req, res) => {
    const { credential } = req.body;
    if (!credential) {
      return res.status(400).send('Missing credential');
    }
    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(503).send('GOOGLE_CLIENT_ID is not configured on the server');
    }

    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch {
      return res.status(401).send('Invalid Google credential');
    }
    // admin access is granted by email, so only trust verified ones
    if (!payload?.sub || !payload.email || !payload.email_verified) {
      return res.status(401).send('Google account email is not verified');
    }

    try {
      const token = crypto.randomBytes(32).toString('base64url');
      const now = Date.now();
      const { user, room } = db.transaction(() => {
        db.prepare(`
          INSERT INTO users (google_sub, email, name, picture, created_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture
        `).run(payload.sub, payload.email, payload.given_name || payload.name || null, payload.picture || null, now);
        const user = db.prepare('SELECT * FROM users WHERE google_sub = ?').get(payload.sub);
        db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
        db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
          .run(hashToken(token), user.id, now + SESSION_TTL_MS);
        const room = getOrCreateRoom(db, user, { claimLegacyHistory: isSiteAdmin(user) });
        return { user, room };
      })();
      res.json({ token, user: toUser(user), room: toRoom(room) });
    } catch (e) {
      console.error(e);
      res.status(500).send('Internal Error');
    }
  });

  app.get('/auth/me', auth.requireUser, (req, res) => {
    try {
      const room = getOrCreateRoom(db, req.user, { claimLegacyHistory: isSiteAdmin(req.user) });
      res.json({ user: toUser(req.user), room: toRoom(room) });
    } catch (e) {
      console.error(e);
      res.status(500).send('Internal Error');
    }
  });

  app.delete('/auth/session', (req, res) => {
    const token = bearerToken(req);
    if (token) {
      db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
    }
    res.send('Signed out');
  });
};
