import 'dotenv/config';

const test = process.env.NODE_ENV === 'test';

export const config = {
  port: Number(process.env.PORT) || 5050,
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/paisaguide',
  jwtSecret: process.env.JWT_SECRET || (test ? 'test-secret-test-secret-test-secret' : ''),
  clientOrigins: (process.env.CLIENT_URL || 'http://localhost:5180').split(',').map((o) => o.trim()),
  production: process.env.NODE_ENV === 'production',
  test,
  sessionDays: 7,
  bcryptRounds: test ? 4 : 12,
};

// Add a currency here and it becomes available everywhere. "decimals" sets the minor unit.
export const CURRENCIES = {
  INR: { name: 'Indian Rupee', locale: 'en-IN', decimals: 2 },
  USD: { name: 'US Dollar', locale: 'en-US', decimals: 2 },
  EUR: { name: 'Euro', locale: 'en-IE', decimals: 2 },
  GBP: { name: 'British Pound', locale: 'en-GB', decimals: 2 },
};