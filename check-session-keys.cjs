const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const DB_PATH = path.join(__dirname, 'database.sqlite');

const db = new sqlite3.Database(DB_PATH, (err) => {
    if (err) {
        console.error('Erro ao conectar ao banco:', err.message);
        return;
    }

    db.all('SELECT id, config FROM sessions', (err, rows) => {
        if (err) {
            console.error('Erro ao consultar sessões:', err.message);
            db.close();
            return;
        }

        console.log(`Encontradas ${rows.length} sessões.`);

        rows.forEach(row => {
            try {
                const config = JSON.parse(row.config);
                console.log(`--- Sessão: ${row.id} ---`);
                console.log(`- apiKey (OpenRouter): ${config.apiKey ? 'SIM (configurada)' : 'NÃO'}`);
                console.log(`- audioApiKey (Groq/OR): ${config.audioApiKey ? 'SIM (configurada)' : 'NÃO'}`);

                if (config.apiKey || config.audioApiKey) {
                    // Se encontrar chaves, podemos sugerir usá-las para o teste
                    console.log(`[Sugestão] Use a chave da sessão ${row.id} para o teste.`);
                }
            } catch (e) {
                console.error(`Erro ao parsear config da sessão ${row.id}`);
            }
        });

        db.close();
    });
});
