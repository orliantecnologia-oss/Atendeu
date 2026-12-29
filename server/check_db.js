const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const dbPath = path.join(__dirname, '..', 'database.sqlite');
const db = new sqlite3.Database(dbPath);

db.all('SELECT * FROM admin_settings', (err, rows) => {
    if (err) {
        console.error('Erro:', err);
    } else {
        console.log('--- ADMIN SETTINGS ---');
        rows.forEach(r => console.log(`${r.key}: ${r.value}`));
    }
    db.close();
});
