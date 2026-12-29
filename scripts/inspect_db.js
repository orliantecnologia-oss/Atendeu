const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = 'C:\\Users\\Suporte\\AppData\\Roaming\\mult-bot-ai\\database.sqlite';
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
    console.log('--- Ultimas 20 mensagens ---');
    db.all("SELECT * FROM messages ORDER BY timestamp DESC LIMIT 20", (err, rows) => {
        if (err) {
            console.error(err);
            return;
        }
        rows.forEach(row => {
            console.log(`[${new Date(row.timestamp).toISOString()}] ${row.role}: ${row.content}`);
        });
    });

    console.log('\n--- Ultimas 5 Jobs Followup ---');
    db.all("SELECT * FROM followup_jobs ORDER BY created_at DESC LIMIT 5", (err, rows) => {
        if (err) {
            console.error(err);
            return;
        }
        console.log(rows);
    });
});

db.close();
