const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const os = require('os');

// Path to the AppData DB (where the app runs)
const appDataDir = path.join(process.env.APPDATA, 'mult-bot-ai');
const dbPath = path.join(appDataDir, 'database.sqlite');

console.log('Checking DB at:', dbPath);

const db = new sqlite3.Database(dbPath, sqlite3.OPEN_READONLY, (err) => {
    if (err) {
        console.error('Error connecting to DB:', err.message);
        process.exit(1);
    }
    console.log('Connected to SQLite.');
});

db.serialize(() => {
    db.all('SELECT * FROM sessions', [], (err, rows) => {
        if (err) {
            console.error('Error reading sessions:', err);
            return;
        }

        console.log(`Found ${rows.length} sessions.`);
        rows.forEach((row) => {
            console.log('--- SESSION ---');
            console.log('ID:', row.id);
            console.log('Name:', row.name);
            console.log('Active:', row.is_active);
            try {
                const config = JSON.parse(row.config);
                console.log(
                    'Config SystemPrompt:',
                    config.systemPrompt ? config.systemPrompt.substring(0, 50) + '...' : 'EMPTY'
                );
                console.log('Config Signature:', config.signature);
                console.log('Config Objective:', config.objective);
                console.log('Config Greeting:', config.greeting);
            } catch (e) {
                console.log('Config JSON Error:', e.message);
                console.log('Raw Config:', row.config);
            }
        });
    });
});

db.close();
