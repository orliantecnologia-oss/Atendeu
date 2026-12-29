/**
 * Cria o administrador mestre ou redefine a senha dele.
 * Uso: npm run create-admin   (a senha é pedida no terminal ou lida de ADMIN_PASSWORD)
 */
const { MASTER_ADMIN_EMAIL } = require('../config');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const readline = require('readline/promises');
const db = require('../db/database');

(async () => {
    await db.ready;
    let password = process.env.ADMIN_PASSWORD;
    if (!password) {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        password = await rl.question(`Nova senha para ${MASTER_ADMIN_EMAIL} (mínimo 10 caracteres): `);
        rl.close();
    }
    if (!password || password.length < 10) throw new Error('A senha precisa ter ao menos 10 caracteres.');

    const hash = await bcrypt.hash(password, 12);
    const user = await db.get('SELECT id FROM users WHERE lower(email) = ?', [MASTER_ADMIN_EMAIL]);
    if (user) {
        await db.run("UPDATE users SET password_hash = ?, role = 'admin' WHERE id = ?", [hash, user.id]);
        console.log('Senha do administrador atualizada.');
    } else {
        const companyId = crypto.randomUUID();
        const now = Date.now();
        await db.run(
            "INSERT INTO companies (id, plan_id, status, trial_ends_at, created_at) VALUES (?, 'master', 'active', ?, ?)",
            [companyId, now + 100 * 365 * 86400000, now]
        );
        await db.run(
            "INSERT INTO users (id, company_id, name, email, password_hash, role, created_at) VALUES (?, ?, 'Administrador', ?, ?, 'admin', ?)",
            [crypto.randomUUID(), companyId, MASTER_ADMIN_EMAIL, hash, now]
        );
        console.log('Administrador criado.');
    }
    await db.close();
})().catch((err) => {
    console.error('Erro:', err.message);
    process.exit(1);
});
