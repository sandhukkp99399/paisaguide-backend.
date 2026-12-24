import mongoose from 'mongoose';

let supportsTransactions;

// Runs work in a database transaction when MongoDB is a replica set (Atlas always is).
// A standalone local server has none, so callers must undo their own partial work when session is undefined.
export async function atomically(work) {
  if (supportsTransactions === undefined) {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    supportsTransactions = Boolean(hello.setName);
  }
  if (!supportsTransactions) return work(undefined);
  return mongoose.connection.transaction((session) => work(session));
}