export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export const Errors = {
  unauthorized: (message = 'Authentication required') => new AppError(401, 'UNAUTHORIZED', message),
  forbidden: (message = 'You do not have permission to perform this action') =>
    new AppError(403, 'FORBIDDEN', message),
  notFound: (message = 'Resource not found') => new AppError(404, 'NOT_FOUND', message),
  conflict: (message = 'Resource conflict') => new AppError(409, 'CONFLICT', message),
  badRequest: (message = 'Invalid request', details?: unknown) =>
    new AppError(400, 'BAD_REQUEST', message, details),
  tooManyRequests: (message = 'Too many requests. Please try again later.') =>
    new AppError(429, 'RATE_LIMITED', message),
  unverifiedDomain: (message = 'Domain ownership must be verified and scope approved before monitoring') =>
    new AppError(403, 'DOMAIN_UNVERIFIED', message),
  ssrfBlocked: (message = 'Target URL blocked by scanner SSRF safety policy') =>
    new AppError(403, 'SSRF_BLOCKED', message),
  scannerDisabled: (message = 'Scanner kill switch is active. All outbound scans are halted.') =>
    new AppError(503, 'SCANNER_KILL_SWITCH', message),
  integrationNotConfigured: (service: string) =>
    new AppError(501, 'INTEGRATION_NOT_CONFIGURED', `${service} integration requires external API credentials.`),
};
