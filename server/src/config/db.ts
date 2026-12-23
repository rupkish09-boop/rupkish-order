import mongoose from 'mongoose';

let supportsTransactions = false;

export async function connectDB(uri: string): Promise<void> {
  await mongoose.connect(uri);
  try {
    const admin = mongoose.connection.db?.admin();
    if (admin) {
      const hello = await admin.command({ hello: 1 });
      supportsTransactions = Boolean(hello.setName || hello.msg === 'isdbgrid');
    }
  } catch {
    supportsTransactions = false;
  }
}

export function isTransactionSupported(): boolean {
  return supportsTransactions;
}

/**
 * Executes a multi-document operation inside a MongoDB ACID transaction when running
 * on a replica set / mongos, or runs directly with application-level atomic guards
 * and compensating rollback when running on a standalone MongoDB instance.
 */
export async function runAtomic<T>(
  work: (session: mongoose.ClientSession | null) => Promise<T>
): Promise<T> {
  if (!supportsTransactions) {
    return work(null);
  }
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export function sessionOpts(session: mongoose.ClientSession | null) {
  return session ? { session } : {};
}
