import pg from 'pg';
const { Pool } = pg;

const password = 'ZZSVsLM71HrbJYUp';
const poolerHost = 'aws-0-us-east-1.pooler.supabase.com';

const urls = [
  // Session pooler (old format, tenant in user)
  `postgresql://postgres.zwwcsgreemdtnmjeetvp:${password}@${poolerHost}:5432/postgres`,
  
  // Transaction pooler (old format, tenant in user)
  `postgresql://postgres.zwwcsgreemdtnmjeetvp:${password}@${poolerHost}:6543/postgres`,

  // Pooler with options (some PgBouncers use this for routing)
  `postgresql://postgres:${password}@${poolerHost}:6543/postgres?options=project%3Dzwwcsgreemdtnmjeetvp`,
  
  // Using the db. domain on port 6543 (SNI proxy to pooler) - Supabase's new IPv4 supported method
  `postgresql://postgres:${password}@db.zwwcsgreemdtnmjeetvp.supabase.co:6543/postgres`,
];

async function testConnection(url) {
  console.log(`\nTesting: ${url.replace(/:[^:@]+@/, ':****@')}`);
  const pool = new Pool({
    connectionString: url,
    connectionTimeoutMillis: 5000,
    ssl: { rejectUnauthorized: false }
  });

  try {
    const client = await pool.connect();
    console.log(`✅ Success!`);
    client.release();
    return true;
  } catch (err) {
    console.log(`❌ Error: ${err.message}`);
    return false;
  } finally {
    await pool.end();
  }
}

async function run() {
  for (const url of urls) {
    await testConnection(url);
  }
}

run().catch(console.error);
