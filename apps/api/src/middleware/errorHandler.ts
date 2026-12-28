import type { Request, Response, NextFunction } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import { AppError } from '../lib/httpError.js';
import { logger } from '../config/logger.js';
import { env } from '../config/env.js';

export function validateBody<T extends ZodTypeAny>(schema: T) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return next(
        new AppError(400, 'VALIDATION_ERROR', 'Request validation failed', parsed.error.flatten().fieldErrors)
      );
    }
    req.body = parsed.data;
    next();
  };
}

export function validateQuery<T extends ZodTypeAny>(schema: T) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      return next(
        new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters', parsed.error.flatten().fieldErrors)
      );
    }
    req.query = parsed.data as typeof req.query;
    next();
  };
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: err.flatten().fieldErrors,
      },
    });
    return;
  }

  // Handle Prisma unique / FK / UUID errors cleanly without leaking SQL internals
  const prismaErr = err as { code?: string; meta?: { target?: string[] } };
  if (prismaErr?.code === 'P2002') {
    res.status(409).json({
      success: false,
      error: {
        code: 'CONFLICT',
        message: 'A record with this unique value already exists.',
      },
    });
    return;
  }
  if (prismaErr?.code === 'P2025') {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'Requested record was not found.' },
    });
    return;
  }
  if (prismaErr?.code === 'P2023' || prismaErr?.code === 'P2007') {
    res.status(400).json({
      success: false,
      error: { code: 'INVALID_IDENTIFIER', message: 'Invalid record identifier format.' },
    });
    return;
  }

  logger.error({ err, method: req.method, path: req.originalUrl }, 'Unhandled API error');

  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: env.NODE_ENV === 'production' ? 'An internal error occurred.' : (err as Error)?.message || 'Internal error',
    },
  });
}
