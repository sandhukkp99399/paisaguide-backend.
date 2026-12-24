// Creates server/.env with a random signing secret. An existing file is never changed.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../../.env', import.meta.url);
if (existsSync(file)) {
  console.log('.env already exists; nothing changed.');
} else {
  const example = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
  writeFileSync(file, example.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${randomBytes(48).toString('base64url')}`));
  console.log('Created server/.env with a new random secret.');
}
