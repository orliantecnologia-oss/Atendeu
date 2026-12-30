/** Uma instalação atende um dono só. O nome vem das primeiras versões, e os bancos antigos dependem dele. */
const db = require('../db/database');

const COMPANY = 'pessoal';
const MAIN = 'principal';

const ensureOwner = () =>
    db.run("INSERT OR IGNORE INTO companies (id, plan_id, status, created_at) VALUES (?, 'pessoal', 'active', ?)", [COMPANY, Date.now()]);

module.exports = { COMPANY, MAIN, ensureOwner };
