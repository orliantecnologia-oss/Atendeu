const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('../db/database');
const { DATA_DIR, HOST, PORT } = require('../config');

/** Versão pessoal: uma conta só, criada sozinha na primeira execução. */
const OWNER = 'dono';
const COMPANY = 'pessoal';
const LINK_MS = 10 * 60000;

const panelUrl = () => `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}`;

const setPassword = async (password) =>
    db.run('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(password, 12), OWNER]);

async function ensureOwner() {
    if (await db.get('SELECT id FROM users WHERE id = ?', [OWNER])) return;
    const password = crypto.randomBytes(12).toString('base64url');
    const now = Date.now();
    await db.run("INSERT OR IGNORE INTO companies (id, plan_id, status, created_at) VALUES (?, 'pessoal', 'active', ?)", [COMPANY, now]);
    await db.run("INSERT INTO users (id, company_id, name, email, password_hash, created_at) VALUES (?, ?, 'Dono', 'dono@multbot.local', '', ?)", [
        OWNER, COMPANY, now
    ]);
    await setPassword(password);
    fs.writeFileSync(path.join(DATA_DIR, 'acesso.txt'), `Painel: ${panelUrl()}\nSenha: ${password}\n`, { mode: 0o600 });
}

const links = new Map(); // código -> validade

/** Endereço que entra no painel sem digitar a senha. Vale uma vez, por 10 minutos. */
function createLink() {
    const code = crypto.randomBytes(24).toString('base64url');
    links.set(code, Date.now() + LINK_MS);
    return `${panelUrl()}/#entrar=${code}`;
}

function useLink(code) {
    const until = links.get(code);
    links.delete(code);
    return until > Date.now();
}

module.exports = { OWNER, COMPANY, panelUrl, ensureOwner, setPassword, createLink, useLink };
