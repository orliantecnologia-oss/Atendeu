const fs = require('fs');
const path = require('path');
const db = require('../db/database');

const MIGRATION_DIR = path.join(__dirname, '../../storage');
const SESSIONS_FILE = path.join(__dirname, '../sessions.json');
const LEADS_FILE = path.join(MIGRATION_DIR, 'leads.json');
const COLUMNS_FILE = path.join(MIGRATION_DIR, 'columns.json');
const CHATS_DIR = path.join(MIGRATION_DIR, 'chats');

async function migrate() {
    console.log('=== INICIANDO MIGRAÇÃO PARA SQLITE ===');

    // 1. Migrate Sessions
    if (fs.existsSync(SESSIONS_FILE)) {
        try {
            const sessions = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
            console.log(`Migrando ${sessions.length} sessões...`);

            for (const s of sessions) {
                await db.run(`INSERT OR REPLACE INTO sessions (id, name, config, is_active) VALUES (?, ?, ?, ?)`, [
                    s.id,
                    s.name,
                    JSON.stringify(s),
                    s.active ? 1 : 0
                ]);
            }
            console.log('✅ Sessões migradas.');
        } catch (e) {
            console.error('❌ Erro ao migrar sessões:', e.message);
        }
    }

    // 2. Migrate Columns
    if (fs.existsSync(COLUMNS_FILE)) {
        try {
            const columnsData = JSON.parse(fs.readFileSync(COLUMNS_FILE, 'utf8'));
            let count = 0;
            for (const [sessionId, cols] of Object.entries(columnsData)) {
                let order = 0;
                for (const col of cols) {
                    await db.run(
                        `INSERT OR REPLACE INTO kanban_columns (id, session_id, title, color, display_order) VALUES (?, ?, ?, ?, ?)`,
                        [col.id, sessionId, col.title, col.color, order++]
                    );
                    count++;
                }
            }
            console.log(`✅ ${count} Colunas do Kanban migradas.`);
        } catch (e) {
            console.error('❌ Erro ao migrar colunas:', e.message);
        }
    }

    // 3. Migrate Leads
    if (fs.existsSync(LEADS_FILE)) {
        try {
            const leads = JSON.parse(fs.readFileSync(LEADS_FILE, 'utf8'));
            console.log(`Migrando ${leads.length} leads...`);

            for (const lead of leads) {
                await db.run(
                    `INSERT OR REPLACE INTO leads (
                        id, session_id, chat_id, name, status, temperature, tags, 
                        profile_pic_url, summary, email, last_update, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        lead.id,
                        lead.sessionId,
                        lead.chatId,
                        lead.name,
                        lead.status,
                        lead.temperature,
                        JSON.stringify(lead.tags || []),
                        lead.profilePicUrl,
                        lead.summary,
                        lead.email,
                        lead.lastUpdate,
                        lead.createdAt
                    ]
                );
            }
            console.log('✅ Leads migrados.');
        } catch (e) {
            console.error('❌ Erro ao migrar leads:', e.message);
        }
    }

    // 4. Migrate Chat History
    if (fs.existsSync(CHATS_DIR)) {
        try {
            const files = fs.readdirSync(CHATS_DIR);
            console.log(`Encontrados ${files.length} arquivos de chat. Migrando...`);

            for (const file of files) {
                if (!file.endsWith('.json')) continue;
                // Filename is "safe_chat_id.json", we need to infer chatId is mostly intact but sanitization removed special chars.
                // However, leads have the real chatId. We can try to match or just store as is if we accept the sanitized version?
                // Actually, chat history uses sanitized filenames.
                // But the DB should use real chatIds for relational integrity.
                // Luckily, we can get the real chatId from leads if available, or regex if simple.
                // But wait, ChatHistoryService defined safeId = replace(/[^a-z0-9]/gi, '_').
                // Ideally we should have stored the real chatId inside the JSON too.
                // Let's check the JSON content.

                const data = JSON.parse(fs.readFileSync(path.join(CHATS_DIR, file), 'utf8'));
                // Assuming data is array of { role, content, timestamp }
                // We need the chatId.
                // Reversing the sanitization is hard.
                // Heuristic: If we have a matching lead/session, maybe we can map it?
                // ALTERNATIVE: For this v1 migration, we extract chatId from filename as best effort,
                // OR we accept that historical messages might be disconnected if we can't fully reconstruct.
                // BUT, most chatIds are phone numbers like 5511999999999@s.whatsapp.net
                // This becomes 5511999999999_s_whatsapp_net.json
                // We can reconstruct easily!

                let chatId = file.replace('.json', '');
                // Replace last _s_whatsapp_net with @s.whatsapp.net if matches
                if (chatId.includes('_s_whatsapp_net')) {
                    chatId = chatId.replace('_s_whatsapp_net', '@s.whatsapp.net');
                } else if (chatId.includes('_g_us')) {
                    // Groups
                    chatId = chatId.replace('_g_us', '@g.us');
                }

                if (Array.isArray(data)) {
                    for (const msg of data) {
                        await db.run(`INSERT INTO messages (chat_id, role, content, timestamp) VALUES (?, ?, ?, ?)`, [
                            chatId,
                            msg.role,
                            msg.content,
                            msg.timestamp || Date.now()
                        ]);
                    }
                }
            }
            console.log('✅ Histórico de chats migrado.');
        } catch (e) {
            console.error('❌ Erro ao migrar chats:', e.message);
        }
    }

    console.log('=== MIGRAÇÃO CONCLUÍDA ===');
}

// Give time for DB to connect
setTimeout(migrate, 1000);
