const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'database.sqlite');
const db = new sqlite3.Database(DB_PATH);

const email = process.env.MASTER_ADMIN_EMAIL || 'conectacamposrj@gmail.com';
const password = process.env.ADMIN_PASSWORD;
if (!password) {
    console.error('Defina ADMIN_PASSWORD. Para criar o administrador, prefira: cd server && npm run create-admin');
    process.exit(1);
}

db.get('SELECT * FROM users WHERE email = ?', [email], async (err, user) => {
    if (err) {
        console.error('Erro ao consultar banco:', err);
        process.exit(1);
    }

    if (!user) {
        console.log('Usuário não encontrado.');
        process.exit(0);
    }

    console.log('Usuário encontrado:');
    console.log('ID:', user.id);
    console.log('Role:', user.role);
    console.log('Company ID:', user.company_id);

    const match = await bcrypt.compare(password, user.password_hash);
    console.log('Senha coincide:', match);

    if (!match || user.role !== 'admin') {
        console.log('Corrigindo usuário...');
        const newHash = await bcrypt.hash(password, 10);
        db.run('UPDATE users SET password_hash = ?, role = ? WHERE id = ?', [newHash, 'admin', user.id], (err) => {
            if (err) {
                console.error('Erro ao atualizar usuário:', err);
            } else {
                console.log('Usuário atualizado com sucesso (Senha e Role Admin).');
            }
            db.close();
        });
    } else {
        db.close();
    }
});
