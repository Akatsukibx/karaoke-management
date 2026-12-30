import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

export function ensureFirebaseAdmin(projectId) {
  if (getApps().length === 0) {
    initializeApp(projectId ? { projectId } : undefined);
  }
  return getAuth();
}

export function extractBearerToken(req) {
  const header = req?.headers?.authorization || '';
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return '';
}

export function createFirebaseAuthMiddleware({ projectId = '', verifyTokenFn = null } = {}) {
  let verifier = verifyTokenFn;

  return async (req, res, next) => {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'กรุณาเข้าสู่ระบบด้วย Google ก่อนใช้งาน' });
    }

    try {
      if (!verifier) {
        const auth = ensureFirebaseAdmin(projectId);
        verifier = (idToken) => auth.verifyIdToken(idToken);
      }
      const decoded = await verifier(token);
      if (!decoded || !decoded.uid) {
        return res.status(401).json({ error: 'UNAUTHORIZED', message: 'โทเค็นไม่ถูกต้อง' });
      }
      req.user = {
        uid: decoded.uid,
        email: decoded.email || '',
        name: decoded.name || decoded.email || 'ผู้ร้อง',
      };
      return next();
    } catch {
      return res.status(401).json({ error: 'UNAUTHORIZED', message: 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่' });
    }
  };
}
