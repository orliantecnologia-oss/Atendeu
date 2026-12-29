const sqlite3 = require('../server/node_modules/sqlite3').verbose();
const path = require('path');

const dbPath = 'C:\\Users\\Suporte\\AppData\\Roaming\\mult-bot-ai\\database.sqlite';
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
    console.log('--- Unpausing Bot for All Leads ---');
    db.run("UPDATE leads SET bot_paused = 0", function (err) {
        if (err) {
            console.error(err);
            return;
        }
        console.log(`Updated ${this.changes} rows. Bot Unpaused.`);
    });
});

db.close();
