const mongoose = require('mongoose');

/**
 * Runs an operation inside a MongoDB ACID transaction when connected to a replica set (e.g. Atlas),
 * and gracefully executes without a session on standalone local mongod instances.
 */
const runWithOptionalTransaction = async (fn) => {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err) {
    // Error code 20 / IllegalOperation occurs on standalone mongod without replica set
    if (
      err.code === 20 ||
      err.codeName === 'IllegalOperation' ||
      (err.message && err.message.includes('Transaction numbers are only allowed on a replica set'))
    ) {
      return fn(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
};

module.exports = {
  runWithOptionalTransaction,
};

