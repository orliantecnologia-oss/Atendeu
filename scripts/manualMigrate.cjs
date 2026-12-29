const db = require('../server/db/database');

async function migrate() {
    console.log('--- EXECUTANDO MIGRATIONS MANUAIS ---');

    const schemas = [
        `CREATE TABLE IF NOT EXISTS tasks (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL,
            chat_id TEXT,
            title TEXT NOT NULL,
            due_date INTEGER,
            status TEXT DEFAULT 'pending',
            created_at INTEGER
        )`,
        `CREATE TABLE IF NOT EXISTS notifications (
            id TEXT PRIMARY KEY,
            session_id TEXT NOT NULL,
            type TEXT NOT NULL,
            message TEXT NOT NULL,
            is_read INTEGER DEFAULT 0,
            created_at INTEGER
        )`
    ];

    for (const schema of schemas) {
        try {
            await db.run(schema);
            console.log('✅ Comando executado com sucesso.');
        } catch (err) {
            console.error('❌ Erro ao executar comando:', err.message);
        }
    }

    console.log('--- MIGRATIONS CONCLUÍDAS ---');
    process.exit(0);
}

migrate();
