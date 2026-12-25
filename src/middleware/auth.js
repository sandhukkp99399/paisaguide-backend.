import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { HttpError } from '../lib/http.js';
import { User } from '../models.js';

const COOKIE = 'pg_session';
// In production the website and API are on different domains, so the cookie must be allowed cross-site.
// requireAppHeader and the CORS list in app.js protect against forged requests.
const options = { httpOnly: true, sameSite: config.production ? 'none' : 'lax', secure: config.production, path: '/' };

export function startSession(res, user) {
  const token = jwt.sign({ sub: String(user._id), v: user.tokenVersion }, config.jwtSecret, { algorithm: 'HS256', expiresIn: `${config.sessionDays}d` });
  res.cookie(COOKIE, token, { ...options, maxAge: config.sessionDays * 86400000 });
}
export const endSession = (res) => res.clearCookie(COOKIE, options);

export async function requireUser(req, res, next) {
  let payload;
  try {
    payload = jwt.verify(req.cookies[COOKIE], config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    throw new HttpError(401, 'Please log in to continue.');
  }
  // Changing the password raises tokenVersion, which ends every older session.
  const user = await User.findById(payload.sub);
  if (!user || user.tokenVersion !== payload.v) throw new HttpError(401, 'Your session has ended. Please log in again.');
  req.user = user;
  next();
}

// Other websites cannot send this header without a CORS check, which blocks forged requests.
export function requireAppHeader(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.get('X-Requested-With') === 'PaisaGuide') return next();
  throw new HttpError(403, 'This request did not come from PaisaGuide.');
}