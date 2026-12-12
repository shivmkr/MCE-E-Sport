import dotenv from 'dotenv';
import readline from 'readline';
import { initDatabase, db, logAudit } from './db';
import { hashPassword } from './auth';

dotenv.config();
initDatabase();

const DEFAULT_ADMIN_EMAIL = 'shivamkumarsv616@gmail.com';

function promptHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function runSetup() {
  const existing = db.prepare('SELECT id, email FROM admins LIMIT 1').get() as
    | { id: number; email: string }
    | undefined;

  if (existing) {
    console.error(`One-time setup blocked: an administrator (${existing.email}) already exists.`);
    process.exit(1);
  }

  const email = (
    process.env.ADMIN_SETUP_EMAIL ||
    process.env.ADMIN_EMAIL ||
    DEFAULT_ADMIN_EMAIL
  )
    .trim()
    .toLowerCase();
  const name = (process.env.ADMIN_SETUP_NAME || 'Shivam Kumar (Super Admin)').trim();
  let password = (process.env.ADMIN_SETUP_PASSWORD || process.env.ADMIN_PASSWORD || '').trim();

  if (!password) {
    if (!process.stdin.isTTY) {
      console.error(
        'Set ADMIN_PASSWORD (or ADMIN_SETUP_PASSWORD) environment variable when running non-interactively.'
      );
      process.exit(1);
    }
    password = await promptHidden(`Enter password for Super Admin (${email}, min 8 chars): `);
  }

  if (password.length < 8) {
    console.error('Password must be at least 8 characters.');
    process.exit(1);
  }

  const passwordHash = hashPassword(password);
  const now = new Date().toISOString();
  const info = db
    .prepare(
      'INSERT INTO admins (name, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
    )
    .run(name, email, passwordHash, 'super_admin', now);

  logAudit(Number(info.lastInsertRowid), name, 'ADMIN_SETUP_SCRIPT', 'admin', String(info.lastInsertRowid), `Created Super Admin ${email}`);
  console.log(`Super Admin account created successfully for ${email}.`);
}

runSetup();
