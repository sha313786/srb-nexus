import './dnsFallback';
import { Pool } from 'pg';
import { logger } from './logger';

export class DatabaseService {
  private connected: boolean = false;
  private client: Pool | null = null;

  public get isConnected(): boolean {
    return this.connected;
  }

  public async connect(): Promise<void> {
    try {
      const isLocal =
        !process.env.DATABASE_URL ||
        process.env.DATABASE_URL.includes('localhost') ||
        process.env.DATABASE_URL.includes('127.0.0.1') ||
        process.env.DATABASE_URL.includes('@postgres:');

      const useSsl =
        process.env.DB_SSL === 'true' ||
        (process.env.NODE_ENV === 'production' && !isLocal) ||
        (process.env.DATABASE_URL?.includes('sslmode=require') ?? false);

      // Initialize the database connection client/pool with idle connection reaping and error resilience
      this.client = new Pool({
        connectionString: process.env.DATABASE_URL,
        ssl: useSsl ? { rejectUnauthorized: false } : false,
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 10000,
      });

      // Handle idle client connection errors (e.g. Neon serverless idle disconnects)
      // to prevent unhandled EventEmitter error crashes
      this.client.on('error', (err: Error) => {
        logger.error({ err }, '[DATABASE] Unexpected error on idle database client in pool (auto-reconnected)');
      });

      // Verify connection with a ping
      await this.client.query('SELECT 1');

      this.connected = true;
      logger.info('Database connection established successfully');
    } catch (err) {
      this.connected = false;
      logger.error({ err }, 'Failed to connect to database');
      throw err;
    }
  }

  public async disconnect(): Promise<void> {
    if (this.client) {
      await this.client.end();
    }
    this.connected = false;
    logger.info('Database disconnected');
  }

  /**
   * Execute a parameterized query.
   * Returns the full query result rows array.
   */
  public async query<T = any>(text: string, params?: any[]): Promise<T[]> {
    if (!this.client || !this.connected) {
      throw new Error('Database is not connected');
    }
    const result = await this.client.query(text, params);
    return result.rows as T[];
  }

  /**
   * Run a query in a transaction. The transaction is committed on success
   * and rolled back on error. Use for atomic economy transfers and similar
   * multi-statement operations.
   *
   * Usage example:
   *   await db.queryTransaction([
   *     'UPDATE user_economy SET balance = balance - $1 WHERE guild_id = $2 AND user_id = $3',
   *     [amount, guildId, userId],
   *     'UPDATE user_economy SET balance = balance + $1 WHERE guild_id = $2 AND user_id = $4',
   *     [amount, targetGuildId, targetUserId]
   *   ])
   */
  public async queryTransaction(queries: (string | [string, any[]])[]): Promise<any> {
    if (!this.client || !this.connected) {
      throw new Error('Database is not connected');
    }
    return this.client.connect().then(async (client) => {
      try {
        await client.query('BEGIN');
        for (const item of queries) {
          const [sql, params] = Array.isArray(item) ? item : [item, undefined];
          await client.query(sql, params);
        }
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    });
  }
}

export const db = new DatabaseService();