import crypto from 'node:crypto';

export function extractPinFromRequest(req) {
  if (!req) return '';
  if (req.query && typeof req.query.pin === 'string' && req.query.pin.trim()) {
    return req.query.pin.trim();
  }
  const headerPin = req.headers?.['x-room-pin'];
  if (typeof headerPin === 'string' && headerPin.trim()) {
    return headerPin.trim();
  }
  if (typeof req.url === 'string' && req.url.includes('?')) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      return (parsed.searchParams.get('pin') || '').trim();
    } catch {
      return '';
    }
  }
  return '';
}

export function isValidPin(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(provided.trim(), 'utf8');
  const b = Buffer.from(expected.trim(), 'utf8');
  if (a.length === 0 || b.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createPinMiddleware(expectedPin) {
  return (req, res, next) => {
    const provided = extractPinFromRequest(req);
    if (!isValidPin(provided, expectedPin)) {
      return res.status(401).json({ error: 'INVALID_PIN' });
    }
    return next();
  };
}
