import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { AppError } from '../utils/errors.js';

export const JWT_SECRET = process.env.JWT_SECRET || 'clothflow_erp_dev_secret_change_in_prod';

export interface AuthRequest extends Request {
  userId?: mongoose.Types.ObjectId;
}

export function signAuthToken(userId: string): string {
  return jwt.sign({ userId }, JWT_SECRET, { expiresIn: '30d' });
}

export function requireAuth(req: AuthRequest, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token = '';

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
  } else if (typeof req.query.token === 'string' && req.query.token.trim()) {
    token = req.query.token.trim();
  }

  if (!token) {
    next(new AppError(401, 'Authentication required. Please log in.'));
    return;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { userId: string };
    if (!decoded.userId || !mongoose.Types.ObjectId.isValid(decoded.userId)) {
      next(new AppError(401, 'Invalid authentication token'));
      return;
    }
    req.userId = new mongoose.Types.ObjectId(decoded.userId);
    next();
  } catch {
    next(new AppError(401, 'Session expired or invalid token. Please log in again.'));
  }
}
