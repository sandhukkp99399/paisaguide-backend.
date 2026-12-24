import { AccountActivity } from '../models.js';

// Never pass passwords, tokens or free-text form input as metadata.
export async function logActivity(userId, action, referenceId, metadata = {}) {
  try {
    await AccountActivity.create({ userId, action, referenceId, metadata });
  } catch (error) {
    console.error('Activity not recorded:', error.message);
  }
}