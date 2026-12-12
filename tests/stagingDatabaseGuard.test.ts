import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import {
  STAGING_DATABASE_NAME,
  clearLastMongoConnectionError,
  connectToDatabase,
  extractDatabaseNameFromMongoUri,
  getLastMongoConnectionError,
  isStagingModeActive,
  resolveExpectedMongoDatabaseName,
  resolveMongoConnectionOptions,
  validateConnectedDatabaseIdentity,
  validateMongoUriDatabaseIdentity,
} from '../server/services/mongoService.ts';
import {
  DatabasePersistenceError,
  ensureAuthoritativeMongoReady,
  isMongoAuthoritative,
} from '../server/utils/mongoPersistence.ts';
import { isDistributedMongoRequired } from '../server/services/authSecurityStore.ts';
import { handleDbDiagnostics } from '../server/routes/diagnosticsHandlers.ts';

function saveEnv(keys: string[]): Record<string, string | undefined> {
  const saved: Record<string, string | undefined> = {};
  for (const key of keys) {
    saved[key] = process.env[key];
  }
  return saved;
}

function restoreEnv(saved: Record<string, string | undefined>): void {
  for (const [key, val] of Object.entries(saved)) {
    if (val === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = val;
    }
  }
}

const ENV_KEYS = [
  'APP_ENV',
  'STAGING_MODE',
  'EXPECTED_MONGODB_DB',
  'MONGODB_URI',
  'MONGO_URI',
  'MONGODB_AUTO_INDEX',
  'NODE_ENV',
  'VERCEL',
  'JWT_SECRET',
];

test('extractDatabaseNameFromMongoUri parses SRV, multi-host, omitted, and invalid URIs safely', () => {
  assert.equal(
    extractDatabaseNameFromMongoUri(
      'mongodb+srv://habit_staging_app:testpass@cluster0.example.mongodb.net/habit_tracker_staging?retryWrites=true&w=majority'
    ),
    'habit_tracker_staging'
  );
  assert.equal(
    extractDatabaseNameFromMongoUri(
      'mongodb+srv://user:pass@cluster0.example.mongodb.net/Habit-Task?appName=Cluster0'
    ),
    'Habit-Task'
  );
  assert.equal(
    extractDatabaseNameFromMongoUri(
      'mongodb://user:p%40ss@host1:27017,host2:27017/habit_tracker_staging?replicaSet=rs0'
    ),
    'habit_tracker_staging'
  );
  assert.equal(
    extractDatabaseNameFromMongoUri(
      'mongodb+srv://user:pass@cluster0.example.mongodb.net/?retryWrites=true'
    ),
    ''
  );
  assert.equal(
    extractDatabaseNameFromMongoUri('mongodb+srv://user:pass@cluster0.example.mongodb.net'),
    ''
  );
  assert.equal(extractDatabaseNameFromMongoUri('not-a-mongodb-uri'), null);
});

test('staging mode helpers enforce habit_tracker_staging and keep autoIndex disabled', () => {
  assert.equal(isStagingModeActive({}), false);
  assert.equal(isStagingModeActive({ APP_ENV: 'staging' }), true);
  assert.equal(isStagingModeActive({ APP_ENV: 'STAGING' }), true);
  assert.equal(isStagingModeActive({ STAGING_MODE: 'true' }), true);
  assert.equal(isStagingModeActive({ STAGING_MODE: '1' }), true);

  assert.equal(resolveExpectedMongoDatabaseName({}), null);
  assert.equal(resolveExpectedMongoDatabaseName({ APP_ENV: 'staging' }), STAGING_DATABASE_NAME);
  assert.equal(
    resolveExpectedMongoDatabaseName({ APP_ENV: 'staging', EXPECTED_MONGODB_DB: 'Habit-Task' }),
    STAGING_DATABASE_NAME
  );
  assert.equal(
    resolveExpectedMongoDatabaseName({ EXPECTED_MONGODB_DB: 'habit_tracker_staging' }),
    'habit_tracker_staging'
  );

  const opts = resolveMongoConnectionOptions({
    NODE_ENV: 'development',
    APP_ENV: 'staging',
    MONGODB_AUTO_INDEX: 'true',
  });
  assert.equal(opts.autoIndex, false, 'staging mode must never enable cold-start autoIndex');
});

test('validateMongoUriDatabaseIdentity and validateConnectedDatabaseIdentity block production or test databases in staging mode', () => {
  const prodUriCheck = validateMongoUriDatabaseIdentity(
    'mongodb+srv://user:secret@cluster0.example.mongodb.net/Habit-Task?retryWrites=true',
    { APP_ENV: 'staging' }
  );
  assert.equal(prodUriCheck.ok, false);
  assert.equal(prodUriCheck.expectedDatabaseName, 'habit_tracker_staging');
  assert.equal(prodUriCheck.actualDatabaseName, 'Habit-Task');
  assert.equal(prodUriCheck.reason?.includes('secret'), false);

  const omittedDbCheck = validateMongoUriDatabaseIdentity(
    'mongodb+srv://user:secret@cluster0.example.mongodb.net/?retryWrites=true',
    { APP_ENV: 'staging' }
  );
  assert.equal(omittedDbCheck.ok, false);
  assert.equal(omittedDbCheck.actualDatabaseName, '(default/test)');

  const validUriCheck = validateMongoUriDatabaseIdentity(
    'mongodb+srv://habit_staging_app:secret@cluster0.example.mongodb.net/habit_tracker_staging?retryWrites=true',
    { APP_ENV: 'staging', EXPECTED_MONGODB_DB: 'habit_tracker_staging' }
  );
  assert.equal(validUriCheck.ok, true);
  assert.equal(validUriCheck.actualDatabaseName, 'habit_tracker_staging');

  const conflictingExpectedCheck = validateMongoUriDatabaseIdentity(
    'mongodb+srv://habit_staging_app:secret@cluster0.example.mongodb.net/habit_tracker_staging?retryWrites=true',
    { APP_ENV: 'staging', EXPECTED_MONGODB_DB: 'Habit-Task' }
  );
  assert.equal(conflictingExpectedCheck.ok, false);
  assert.match(conflictingExpectedCheck.reason || '', /EXPECTED_MONGODB_DB/);

  const mismatchConnected = validateConnectedDatabaseIdentity('Habit-Task', {
    STAGING_MODE: 'true',
  });
  assert.equal(mismatchConnected.ok, false);

  const conflictingConnected = validateConnectedDatabaseIdentity('habit_tracker_staging', {
    APP_ENV: 'staging',
    EXPECTED_MONGODB_DB: 'Habit-Task',
  });
  assert.equal(conflictingConnected.ok, false);

  const validConnected = validateConnectedDatabaseIdentity('habit_tracker_staging', {
    APP_ENV: 'staging',
    EXPECTED_MONGODB_DB: 'habit_tracker_staging',
  });
  assert.equal(validConnected.ok, true);
});

test('connectToDatabase aborts before connecting when staging mode targets Habit-Task or omits DB name', async () => {
  const savedEnv = saveEnv(ENV_KEYS);
  const origConnect = mongoose.connect;
  const origDisconnect = mongoose.disconnect;
  let connectCalls = 0;

  try {
    clearLastMongoConnectionError();
    process.env.APP_ENV = 'staging';
    process.env.MONGODB_URI =
      'mongodb+srv://prod_user:supersecret@cluster0.example.mongodb.net/Habit-Task?retryWrites=true';
    delete process.env.MONGO_URI;

    (mongoose as any).connect = async () => {
      connectCalls += 1;
      return mongoose;
    };
    (mongoose as any).disconnect = async () => {};

    const connProd = await connectToDatabase();
    assert.equal(connProd, null);
    assert.equal(connectCalls, 0, 'must abort before mongoose.connect when URI points to Habit-Task');
    const errProd = getLastMongoConnectionError() || '';
    assert.match(errProd, /Habit-Task/);
    assert.match(errProd, /habit_tracker_staging/);
    assert.equal(errProd.includes('supersecret'), false);

    process.env.MONGODB_URI =
      'mongodb+srv://user:supersecret@cluster0.example.mongodb.net/?retryWrites=true';
    const connDefault = await connectToDatabase();
    assert.equal(connDefault, null);
    assert.equal(connectCalls, 0, 'must abort before mongoose.connect when URI omits database name');
  } finally {
    (mongoose as any).connect = origConnect;
    (mongoose as any).disconnect = origDisconnect;
    clearLastMongoConnectionError();
    restoreEnv(savedEnv);
  }
});

test('connectToDatabase disconnects immediately on post-connect mismatch and succeeds on habit_tracker_staging', async () => {
  const savedEnv = saveEnv(ENV_KEYS);
  const origConnect = mongoose.connect;
  const origDisconnect = mongoose.disconnect;
  const connObj: any = mongoose.connection;
  const origReadyState = Object.getOwnPropertyDescriptor(connObj, 'readyState');
  const origDb = Object.getOwnPropertyDescriptor(connObj, 'db');
  const origName = Object.getOwnPropertyDescriptor(connObj, 'name');
  let disconnectCalls = 0;

  try {
    clearLastMongoConnectionError();
    process.env.APP_ENV = 'staging';
    process.env.MONGODB_URI =
      'mongodb+srv://habit_staging_app:stagingsecret@cluster0.example.mongodb.net/habit_tracker_staging?retryWrites=true';

    let simulatedDbName = 'Habit-Task';
    let simulatedReadyState = 0;

    Object.defineProperty(connObj, 'readyState', {
      configurable: true,
      get: () => simulatedReadyState,
    });
    Object.defineProperty(connObj, 'db', {
      configurable: true,
      get: () => ({ databaseName: simulatedDbName }),
    });
    Object.defineProperty(connObj, 'name', {
      configurable: true,
      get: () => simulatedDbName,
    });

    (mongoose as any).connect = async (_uri: string, opts: any) => {
      assert.equal(opts.autoIndex, false);
      simulatedReadyState = 1;
      return mongoose;
    };
    (mongoose as any).disconnect = async () => {
      disconnectCalls += 1;
      simulatedReadyState = 0;
    };

    // 1. Simulate server reporting wrong database despite URI
    const badConn = await connectToDatabase();
    assert.equal(badConn, null);
    assert.equal(disconnectCalls, 1, 'must immediately disconnect if connected DB is not habit_tracker_staging');
    assert.match(getLastMongoConnectionError() || '', /Habit-Task/);

    // 2. Simulate expected staging database
    simulatedDbName = 'habit_tracker_staging';
    const goodConn = await connectToDatabase();
    assert.equal(goodConn, mongoose);
    assert.equal(getLastMongoConnectionError(), null);

    // 3. Cached connection must still abort & disconnect if env switches or DB identity drifts
    simulatedDbName = 'test';
    const cachedMismatch = await connectToDatabase();
    assert.equal(cachedMismatch, null);
    assert.equal(disconnectCalls, 2);
  } finally {
    if (origReadyState) Object.defineProperty(connObj, 'readyState', origReadyState);
    else delete connObj.readyState;
    if (origDb) Object.defineProperty(connObj, 'db', origDb);
    else delete connObj.db;
    if (origName) Object.defineProperty(connObj, 'name', origName);
    else delete connObj.name;
    (mongoose as any).connect = origConnect;
    (mongoose as any).disconnect = origDisconnect;
    clearLastMongoConnectionError();
    restoreEnv(savedEnv);
  }
});

test('staging mode refuses local/ephemeral fallback and fails closed when connection aborts or URI is missing', async () => {
  const savedEnv = saveEnv(ENV_KEYS);
  const origConnect = mongoose.connect;

  try {
    clearLastMongoConnectionError();
    process.env.APP_ENV = 'staging';
    process.env.NODE_ENV = 'development';
    delete process.env.VERCEL;
    delete process.env.MONGODB_URI;
    delete process.env.MONGO_URI;

    assert.equal(isMongoAuthoritative(), true);
    assert.equal(isDistributedMongoRequired(), true);

    await assert.rejects(
      () => ensureAuthoritativeMongoReady('staging-missing-uri'),
      (err: any) => err instanceof DatabasePersistenceError && err.statusCode === 503
    );

    process.env.MONGODB_URI =
      'mongodb+srv://user:secret@cluster0.example.mongodb.net/Habit-Task?retryWrites=true';
    (mongoose as any).connect = async () => {
      throw new Error('should not connect to Habit-Task');
    };

    await assert.rejects(
      () => ensureAuthoritativeMongoReady('staging-wrong-db'),
      (err: any) => err instanceof DatabasePersistenceError && err.statusCode === 503
    );
  } finally {
    (mongoose as any).connect = origConnect;
    clearLastMongoConnectionError();
    restoreEnv(savedEnv);
  }
});

test('GET /api/diagnostics/db fails closed on aborted staging mismatch and reports habit_tracker_staging when connected', async () => {
  const savedEnv = saveEnv(ENV_KEYS);
  const origConnect = mongoose.connect;
  const origDisconnect = mongoose.disconnect;
  const connObj: any = mongoose.connection;
  const origReadyState = Object.getOwnPropertyDescriptor(connObj, 'readyState');
  const origDb = Object.getOwnPropertyDescriptor(connObj, 'db');
  const origName = Object.getOwnPropertyDescriptor(connObj, 'name');

  try {
    clearLastMongoConnectionError();
    process.env.JWT_SECRET = 'test_jwt_secret_for_staging_guard_12345';
    process.env.APP_ENV = 'staging';
    process.env.MONGODB_URI =
      'mongodb+srv://produser:verysecretpassword@cluster0.example.mongodb.net/Habit-Task?retryWrites=true';

    (mongoose as any).connect = async () => {
      throw new Error('must not be called');
    };
    (mongoose as any).disconnect = async () => {};

    const adminToken = jwt.sign(
      { userId: '507f1f77bcf86cd799439011', email: 'admin@example.com', role: 'admin', tokenVersion: 0 },
      process.env.JWT_SECRET,
      { expiresIn: '10m' }
    );

    const makeReq = (): any => ({
      headers: {
        authorization: `Bearer ${adminToken}`,
      },
      cookies: {},
    });

    const makeRes = () => {
      const state: { statusCode: number; body: any; headers: Record<string, string> } = {
        statusCode: 0,
        body: null,
        headers: {},
      };
      const res: any = {
        setHeader(k: string, v: string) {
          state.headers[k] = v;
        },
        status(code: number) {
          state.statusCode = code;
          return this;
        },
        json(payload: any) {
          state.body = payload;
          return this;
        },
      };
      return { res, state };
    };

    // 1. When staging identity check aborts, distributed auth middleware fails closed with 503 (never falls back to local DB)
    const { res: resFail, state: failState } = makeRes();
    await handleDbDiagnostics(makeReq(), resFail);
    assert.equal(failState.statusCode, 503);
    assert.equal(failState.body.status, 'error');
    const lastErr = getLastMongoConnectionError() || '';
    assert.match(lastErr, /Habit-Task/);
    assert.match(lastErr, /habit_tracker_staging/);
    assert.equal(lastErr.includes('verysecretpassword'), false);
    assert.equal(lastErr.includes('produser'), false);

    // 2. When connected to habit_tracker_staging with a valid admin session, diagnostics confirms databaseName
    clearLastMongoConnectionError();
    process.env.MONGODB_URI =
      'mongodb+srv://habit_staging_app:stagingsecret@cluster0.example.mongodb.net/habit_tracker_staging?retryWrites=true';

    let simulatedReadyState = 0;
    Object.defineProperty(connObj, 'readyState', {
      configurable: true,
      get: () => simulatedReadyState,
    });
    Object.defineProperty(connObj, 'db', {
      configurable: true,
      get: () => ({ databaseName: 'habit_tracker_staging' }),
    });
    Object.defineProperty(connObj, 'name', {
      configurable: true,
      get: () => 'habit_tracker_staging',
    });

    (mongoose as any).connect = async () => {
      simulatedReadyState = 1;
      return mongoose;
    };

    const { UserModel } = await import('../server/models/User.ts');
    const { RevokedTokenModel } = await import('../server/models/AuthSecurity.ts');
    const origFindById = UserModel.findById;
    const origExists = RevokedTokenModel.exists;

    (UserModel as any).findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: '507f1f77bcf86cd799439011',
          role: 'admin',
          tokenVersion: 0,
          isActive: true,
          isDeleted: false,
        }),
      }),
    });
    (RevokedTokenModel as any).exists = async () => null;

    try {
      const { res: resOk, state: okState } = makeRes();
      await handleDbDiagnostics(makeReq(), resOk);
      assert.equal(okState.statusCode, 200);
      assert.equal(okState.body.status, 'ok');
      assert.equal(okState.body.stagingMode, true);
      assert.equal(okState.body.expectedDatabaseName, 'habit_tracker_staging');
      assert.equal(okState.body.mongodbConnected, true);
      assert.equal(okState.body.databaseName, 'habit_tracker_staging');
    } finally {
      (UserModel as any).findById = origFindById;
      (RevokedTokenModel as any).exists = origExists;
    }
  } finally {
    if (origReadyState) Object.defineProperty(connObj, 'readyState', origReadyState);
    else delete connObj.readyState;
    if (origDb) Object.defineProperty(connObj, 'db', origDb);
    else delete connObj.db;
    if (origName) Object.defineProperty(connObj, 'name', origName);
    else delete connObj.name;
    (mongoose as any).connect = origConnect;
    (mongoose as any).disconnect = origDisconnect;
    clearLastMongoConnectionError();
    restoreEnv(savedEnv);
  }
});
