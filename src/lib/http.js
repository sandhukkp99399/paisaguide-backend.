import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
export const notFound = (what) => new HttpError(404, `${what} not found.`);

// Parsed input lands on req.data; unknown fields are dropped.
export const body = (schema) => (req, res, next) => { req.data = schema.parse(req.body ?? {}); next(); };
export const query = (schema) => (req, res, next) => { req.filters = schema.parse(req.query); next(); };

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof ZodError) {
    const errors = error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    return res.status(400).json({ message: errors[0]?.message || 'Please check the form.', errors });
  }
  if (error.name === 'CastError') return res.status(400).json({ message: 'That ID is not valid.' });
  if (error.code === 11000) return res.status(409).json({ message: 'That already exists.' });
  const status = error.status || error.statusCode;
  if (status >= 400 && status < 500) {
    const message = error.type === 'entity.parse.failed' ? 'The request is not valid JSON.' : error.message;
    return res.status(status).json({ message, ...error.extra });
  }
  console.error(error);
  res.status(500).json({ message: 'Something went wrong on our side. Please try again.' });
}