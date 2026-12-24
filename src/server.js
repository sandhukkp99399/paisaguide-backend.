import mongoose from 'mongoose';
import { app } from './app.js';
import { config } from './config.js';
import { seedArticles } from './data/articles.js';
import { startScheduler } from './services/recurring.js';

if (config.jwtSecret.length < 32) {
  console.error('JWT_SECRET is missing or shorter than 32 characters. Run "npm run setup" first.');
  process.exit(1);
}
try {
  await mongoose.connect(config.mongoUri);
  // The unique indexes must exist before any recurring job runs.
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  await seedArticles();
} catch (error) {
  console.error('Could not start:', error.message);
  process.exit(1);
}

let timer;
const server = app.listen(config.port, (error) => {
  if (error) {
    console.error('Could not start:', error.message);
    process.exit(1);
  }
  console.log(`PaisaGuide API: http://localhost:${config.port}/api/health`);
  timer = startScheduler();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    clearInterval(timer);
    server.close(() => mongoose.disconnect().then(() => process.exit(0)));
  });
}
