const { DatabaseSync } = require('node:sqlite'); // embutido no Node: nada para compilar ou baixar na instalação
const fs = require('fs');
const path = require('path');
const { DATA_DIR, VERSION } = require('../config');
const { fold } = require('../utils/text');

const DB_PATH = path.join(DATA_DIR, 'database.sqlite');
const MAX_CACHED = 400;

/** O SQLite do Node recusa undefined e booleanos; o sistema usa os dois. */
const bind = (params) => params.map((value) => (value === undefined ? null : typeof value === 'boolean' ? Number(value) : value));

class Database {
    constructor() {
        this.path = DB_PATH;
        this.db = new DatabaseSync(DB_PATH, {
            timeout: 5000,
            enableForeignKeyConstraints: false, // ligado depois das migrações
            enableDoubleQuotedStringLiterals: true
        });
        this.statements = null; // consultas prontas; só depois das migrações, que mudam as tabelas
        this.db.function('plano', { deterministic: true }, (text) => fold(text)); // sem acento nem maiúscula, para as buscas
        // Quem usa o banco na inicialização deve aguardar db.ready.
        this.ready = this.initialize();
        this.ready.catch((err) => console.error('[Database] Falha na inicialização:', err.message));
    }

    async initialize() {
        await this.run('PRAGMA journal_mode = WAL');
        await this.run('PRAGMA synchronous = NORMAL');
        await this.keepOldVersion();
        await this.createTables();
        await this.runMigrations();
        await this.run('PRAGMA foreign_keys = ON');
        this.statements = new Map();
    }

    /** Antes de uma versão nova mexer nas tabelas, guarda uma cópia do banco como estava. */
    async keepOldVersion() {
        const used = await this.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'messages'");
        const major = Number(VERSION.split('.')[0]);
        const { user_version: seen } = await this.get('PRAGMA user_version');
        if (used && seen < major) {
            const dir = path.join(DATA_DIR, 'backups');
            fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
            const file = path.join(dir, `antes-da-versao-${major}.sqlite`);
            if (!fs.existsSync(file)) await this.run('VACUUM INTO ?', [file]);
        }
        await this.run(`PRAGMA user_version = ${Math.max(seen, major)}`);
    }

    async createTables() {
        const schemas = [
            `CREATE TABLE IF NOT EXISTS companies (
                id TEXT PRIMARY KEY,
                plan_id TEXT DEFAULT 'trial',
                status TEXT DEFAULT 'active',
                trial_ends_at INTEGER,
                ip_address TEXT,
                created_at INTEGER
            )`,
            `CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                name TEXT,
                config TEXT,
                is_active INTEGER DEFAULT 0,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS leads (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                session_id TEXT,
                chat_id TEXT,
                name TEXT,
                status TEXT,
                temperature TEXT,
                tags TEXT,
                profile_pic_url TEXT,
                summary TEXT,
                email TEXT,
                history TEXT,
                last_update INTEGER,
                created_at INTEGER,
                bot_paused INTEGER DEFAULT 0,
                last_message_from TEXT,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS kanban_columns (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                session_id TEXT,
                title TEXT,
                color TEXT,
                display_order INTEGER,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                company_id TEXT,
                chat_id TEXT,
                role TEXT,
                content TEXT,
                timestamp INTEGER,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            `CREATE INDEX IF NOT EXISTS idx_messages_chat_id ON messages(chat_id)`,
            `CREATE TABLE IF NOT EXISTS followup_sequences (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                session_id TEXT,
                name TEXT,
                trigger_type TEXT,
                trigger_value TEXT,
                is_active INTEGER DEFAULT 1,
                created_at INTEGER,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS followup_steps (
                id TEXT PRIMARY KEY,
                sequence_id TEXT,
                step_order INTEGER,
                delay_seconds INTEGER,
                delay_min INTEGER,
                delay_max INTEGER,
                is_random_delay INTEGER DEFAULT 0,
                message_content TEXT,
                message_type TEXT DEFAULT 'text',
                FOREIGN KEY (sequence_id) REFERENCES followup_sequences(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS followup_jobs (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                lead_id TEXT,
                sequence_id TEXT,
                session_id TEXT,
                chat_id TEXT,
                current_step_order INTEGER,
                next_run_at INTEGER,
                status TEXT,
                created_at INTEGER,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            // Quick Reply System Tables
            `CREATE TABLE IF NOT EXISTS quick_reply_categories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                company_id TEXT,
                name TEXT NOT NULL,
                icon TEXT DEFAULT 'folder',
                color TEXT DEFAULT '#6B7280',
                display_order INTEGER DEFAULT 0,
                created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS quick_replies (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                variables TEXT DEFAULT '[]',
                usage_count INTEGER DEFAULT 0,
                session_id TEXT,
                created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
                updated_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
                FOREIGN KEY (category_id) REFERENCES quick_reply_categories(id) ON DELETE CASCADE
            )`,
            `CREATE INDEX IF NOT EXISTS idx_quick_replies_category ON quick_replies(category_id)`,
            `CREATE INDEX IF NOT EXISTS idx_quick_replies_session ON quick_replies(session_id)`,
            // Catalog Module Tables
            `CREATE TABLE IF NOT EXISTS catalog_categories (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                session_id TEXT NOT NULL,
                name TEXT NOT NULL,
                icon TEXT DEFAULT 'category',
                display_order INTEGER DEFAULT 0,
                is_active INTEGER DEFAULT 1,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS catalog_products (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                session_id TEXT NOT NULL,
                category_id TEXT,
                name TEXT NOT NULL,
                description TEXT,
                price REAL NOT NULL,
                image_url TEXT,
                is_available INTEGER DEFAULT 1,
                display_order INTEGER DEFAULT 0,
                created_at INTEGER,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
                FOREIGN KEY (category_id) REFERENCES catalog_categories(id) ON DELETE SET NULL
            )`,
            `CREATE TABLE IF NOT EXISTS catalog_variations (
                id TEXT PRIMARY KEY,
                product_id TEXT NOT NULL,
                name TEXT NOT NULL,
                price_modifier REAL DEFAULT 0,
                is_available INTEGER DEFAULT 1,
                FOREIGN KEY (product_id) REFERENCES catalog_products(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS catalog_orders (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                session_id TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                lead_name TEXT,
                status TEXT DEFAULT 'pending',
                subtotal REAL DEFAULT 0,
                delivery_fee REAL DEFAULT 0,
                total REAL DEFAULT 0,
                delivery_address TEXT,
                payment_method TEXT,
                payment_status TEXT DEFAULT 'pending',
                notes TEXT,
                created_at INTEGER,
                updated_at INTEGER,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS catalog_order_items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                order_id TEXT NOT NULL,
                product_id TEXT,
                product_name TEXT NOT NULL,
                variation_name TEXT,
                quantity INTEGER DEFAULT 1,
                unit_price REAL NOT NULL,
                FOREIGN KEY (order_id) REFERENCES catalog_orders(id) ON DELETE CASCADE
            )`,
            `CREATE INDEX IF NOT EXISTS idx_catalog_products_session ON catalog_products(session_id)`,
            `CREATE INDEX IF NOT EXISTS idx_catalog_orders_session ON catalog_orders(session_id)`,
            `CREATE INDEX IF NOT EXISTS idx_catalog_orders_chat ON catalog_orders(chat_id)`,

            // --- Módulo Agendamento (Opcional) ---
            `CREATE TABLE IF NOT EXISTS scheduling_appointments (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                session_id TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                customer_name TEXT,
                customer_phone TEXT,
                customer_cpf TEXT,
                service_name TEXT,
                start_time INTEGER NOT NULL,
                end_time INTEGER NOT NULL,
                status TEXT DEFAULT 'confirmed',
                notes TEXT,
                address TEXT,
                created_at INTEGER,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                session_id TEXT NOT NULL,
                chat_id TEXT,
                title TEXT NOT NULL,
                due_date INTEGER,
                status TEXT DEFAULT 'pending',
                created_at INTEGER,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS notifications (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                session_id TEXT NOT NULL,
                type TEXT NOT NULL,
                message TEXT NOT NULL,
                is_read INTEGER DEFAULT 0,
                created_at INTEGER,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            `CREATE TABLE IF NOT EXISTS scheduling_availability (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                session_id TEXT NOT NULL,
                day_of_week INTEGER,
                start_time TEXT,
                end_time TEXT,
                is_active INTEGER DEFAULT 1,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
            `CREATE INDEX IF NOT EXISTS idx_sched_appointments_session ON scheduling_appointments(session_id)`,
            `CREATE INDEX IF NOT EXISTS idx_sched_appointments_time ON scheduling_appointments(start_time)`,
            `CREATE TABLE IF NOT EXISTS contact_notes (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                author TEXT DEFAULT 'human',
                content TEXT NOT NULL,
                created_at INTEGER
            )`,
            `CREATE INDEX IF NOT EXISTS idx_contact_notes ON contact_notes(session_id, chat_id)`,
            `CREATE TABLE IF NOT EXISTS ai_gaps (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                chat_id TEXT,
                question TEXT NOT NULL,
                answer TEXT,
                status TEXT DEFAULT 'open',
                hits INTEGER DEFAULT 1,
                created_at INTEGER,
                updated_at INTEGER
            )`,
            `CREATE INDEX IF NOT EXISTS idx_ai_gaps ON ai_gaps(session_id, status)`,
            `CREATE TABLE IF NOT EXISTS ai_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                chat_id TEXT,
                type TEXT NOT NULL,
                created_at INTEGER
            )`,
            `CREATE INDEX IF NOT EXISTS idx_ai_events ON ai_events(session_id, created_at)`,
            `CREATE TABLE IF NOT EXISTS proactive_sends (
                session_id TEXT NOT NULL,
                day TEXT NOT NULL,
                count INTEGER DEFAULT 0,
                PRIMARY KEY (session_id, day)
            )`,
            `CREATE TABLE IF NOT EXISTS suppressed_contacts (
                session_id TEXT NOT NULL,
                contact_hash TEXT NOT NULL,
                created_at INTEGER,
                PRIMARY KEY (session_id, contact_hash)
            )`,
            `CREATE TABLE IF NOT EXISTS automations (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                name TEXT NOT NULL,
                trigger_type TEXT NOT NULL,
                trigger_value TEXT DEFAULT '',
                conditions TEXT DEFAULT '[]',
                actions TEXT DEFAULT '[]',
                cooldown_hours INTEGER DEFAULT 0,
                is_active INTEGER DEFAULT 0,
                created_at INTEGER
            )`,
            `CREATE INDEX IF NOT EXISTS idx_automations ON automations(session_id, trigger_type)`,
            `CREATE TABLE IF NOT EXISTS automation_runs (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                automation_id TEXT NOT NULL,
                chat_id TEXT,
                status TEXT,
                results TEXT,
                created_at INTEGER
            )`,
            `CREATE INDEX IF NOT EXISTS idx_automation_runs ON automation_runs(automation_id, chat_id, created_at)`,
            // Conversas que esperam o agente (o Muse). Fica no banco porque a máquina dele pode dormir a qualquer momento.
            `CREATE TABLE IF NOT EXISTS agent_queue (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                message_id INTEGER NOT NULL,
                handled_id INTEGER NOT NULL DEFAULT 0,
                since INTEGER NOT NULL,
                claimed_at INTEGER,
                wakes INTEGER NOT NULL DEFAULT 0,
                woken_at INTEGER,
                rejected INTEGER NOT NULL DEFAULT 0,
                draft TEXT,
                UNIQUE (session_id, chat_id)
            )`,
            `CREATE TABLE IF NOT EXISTS webhook_queue (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                url TEXT NOT NULL,
                api_key TEXT,
                payload TEXT NOT NULL,
                attempts INTEGER DEFAULT 0,
                status TEXT DEFAULT 'pending',
                last_error TEXT,
                created_at INTEGER DEFAULT (strftime('%s','now')),
                next_retry INTEGER DEFAULT 0
            )`,
            // Disparos: mesma forma das versões anteriores, para as listas já enviadas continuarem valendo.
            `CREATE TABLE IF NOT EXISTS disparos (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                name TEXT NOT NULL,
                status TEXT NOT NULL,
                reason TEXT,
                columns TEXT NOT NULL,
                versions TEXT NOT NULL,
                pace TEXT NOT NULL,
                request TEXT,
                request_at INTEGER,
                request_wakes INTEGER DEFAULT 0,
                consent_at INTEGER,
                created_at INTEGER NOT NULL,
                started_at INTEGER
            )`,
            `CREATE TABLE IF NOT EXISTS disparo_contatos (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                campaign_id TEXT NOT NULL,
                phone TEXT NOT NULL,
                phone_key TEXT NOT NULL,
                name TEXT NOT NULL,
                vars TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pendente',
                version INTEGER,
                sent_at INTEGER,
                left_at INTEGER,
                error TEXT,
                UNIQUE (campaign_id, phone_key)
            )`,
            `CREATE INDEX IF NOT EXISTS idx_disparo_fila ON disparo_contatos(campaign_id, status, id)`,
            `CREATE INDEX IF NOT EXISTS idx_disparo_telefone ON disparo_contatos(phone_key)`,
            // Empresas a abordar. O envio usa a fila dos disparos; aqui fica de onde veio cada contato e a decisão do dono.
            `CREATE TABLE IF NOT EXISTS prospects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                name TEXT NOT NULL,
                phone TEXT NOT NULL,
                phone_key TEXT NOT NULL,
                segment TEXT NOT NULL DEFAULT '',
                city TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL DEFAULT '',
                note TEXT NOT NULL DEFAULT '',
                found_by TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'novo',
                created_at INTEGER NOT NULL,
                UNIQUE (session_id, phone_key)
            )`,
            // Cada passagem de um contato pelo funil. É daqui que saem as taxas dos relatórios.
            `CREATE TABLE IF NOT EXISTS stage_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                from_stage TEXT,
                to_stage TEXT NOT NULL,
                value REAL,
                created_at INTEGER NOT NULL
            )`,
            `CREATE INDEX IF NOT EXISTS idx_stage_events ON stage_events(session_id, created_at)`,
            // kind: 'texto' sai como está; 'pedido' vira uma tarefa para o Muse escrever na hora marcada.
            `CREATE TABLE IF NOT EXISTS scheduled_messages (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                kind TEXT NOT NULL DEFAULT 'texto',
                content TEXT NOT NULL,
                run_at INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'pendente',
                error TEXT,
                created_at INTEGER NOT NULL,
                sent_at INTEGER
            )`,
            `CREATE INDEX IF NOT EXISTS idx_scheduled_due ON scheduled_messages(status, run_at)`,
            `CREATE TABLE IF NOT EXISTS entry_links (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                name TEXT NOT NULL,
                message TEXT NOT NULL,
                tag TEXT,
                created_at INTEGER NOT NULL
            )`,
            `CREATE TABLE IF NOT EXISTS entry_hits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                link_id TEXT NOT NULL,
                session_id TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                is_new INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            )`,
            `CREATE INDEX IF NOT EXISTS idx_entry_hits ON entry_hits(link_id, created_at)`,
            `CREATE TABLE IF NOT EXISTS ratings (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                chat_id TEXT NOT NULL,
                score INTEGER,
                asked_at INTEGER NOT NULL,
                answered_at INTEGER
            )`,
            `CREATE INDEX IF NOT EXISTS idx_ratings ON ratings(session_id, chat_id, asked_at)`,
            // O que o dono pediu ao Muse pelo painel e não é uma conversa: hoje, montar a configuração do negócio.
            `CREATE TABLE IF NOT EXISTS muse_requests (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                kind TEXT NOT NULL,
                input TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'aberto',
                result TEXT,
                wakes INTEGER NOT NULL DEFAULT 0,
                woken_at INTEGER,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )`
        ];

        for (const schema of schemas) await this.run(schema);
    }

    async ensureColumn(table, column, definition) {
        const columns = await this.all(`PRAGMA table_info(${table})`);
        if (columns.some((c) => c.name === column)) return false;
        await this.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
        return true;
    }

    /** company_id era obrigatório em tabelas que nunca o recebiam: todo INSERT falhava. */
    async relaxCompanyId(table) {
        const columns = await this.all(`PRAGMA table_info(${table})`);
        if (!columns.find((c) => c.name === 'company_id')?.notnull) return;
        const { sql } = await this.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", [table]);
        const names = columns.map((c) => c.name).join(', ');
        const relaxed = sql
            .replace(/company_id TEXT NOT NULL/i, 'company_id TEXT')
            .replace(/CREATE TABLE\s+("?)\w+\1/i, `CREATE TABLE ${table}_new`);
        await this.run('BEGIN');
        try {
            await this.run(relaxed);
            await this.run(`INSERT INTO ${table}_new (${names}) SELECT ${names} FROM ${table}`);
            await this.run(`DROP TABLE ${table}`);
            await this.run(`ALTER TABLE ${table}_new RENAME TO ${table}`);
            await this.run('COMMIT');
        } catch (err) {
            await this.run('ROLLBACK');
            throw err;
        }
    }

    async runMigrations() {
        await this.ensureColumn('leads', 'bot_paused', 'INTEGER DEFAULT 0');
        await this.ensureColumn('leads', 'last_message_from', 'TEXT');
        await this.ensureColumn('leads', 'sentiment', "TEXT DEFAULT 'neutral'");
        await this.ensureColumn('leads', 'opted_out', 'INTEGER DEFAULT 0');
        await this.ensureColumn('leads', 'needs_human_since', 'INTEGER');
        await this.ensureColumn('leads', 'bot_resumed_at', 'INTEGER');
        await this.ensureColumn('leads', 'away_sent_at', 'INTEGER');
        await this.ensureColumn('leads', 'waiting_alert_at', 'INTEGER');
        await this.ensureColumn('leads', 'radar_dismissed_at', 'INTEGER');
        await this.ensureColumn('leads', 'paused_until', 'INTEGER');
        await this.ensureColumn('messages', 'source', 'TEXT');
        await this.ensureColumn('messages', 'wa_id', 'TEXT');
        await this.ensureColumn('messages', 'media', 'TEXT');
        await this.ensureColumn('messages', 'author', 'TEXT'); // de quem é a resposta: muse, dono, sistema ou campanha
        await this.ensureColumn('messages', 'status', 'INTEGER'); // 1 enviada, 2 entregue, 3 lida; 0 falhou
        await this.ensureColumn('messages', 'waveform', 'TEXT');
        await this.ensureColumn('messages', 'seconds', 'INTEGER');
        await this.ensureColumn('messages', 'transcript', 'TEXT');
        await this.ensureColumn('leads', 'value', 'REAL');
        await this.ensureColumn('leads', 'allowed', 'INTEGER DEFAULT 0'); // recebeu um disparo: pode ser atendido mesmo fora da lista
        await this.ensureColumn('leads', 'seen_at', 'INTEGER');
        await this.ensureColumn('kanban_columns', 'kind', 'TEXT');
        await this.ensureColumn('notifications', 'chat_id', 'TEXT');
        await this.ensureColumn('scheduling_appointments', 'reminded_at', 'INTEGER');
        await this.ensureColumn('disparo_contatos', 'chat_id', 'TEXT');
        await this.ensureColumn('disparo_contatos', 'wa_id', 'TEXT');
        await this.ensureColumn('disparo_contatos', 'receipt', 'INTEGER');
        await this.ensureColumn('disparo_contatos', 'replied_at', 'INTEGER');
        await this.ensureColumn('disparos', 'start_at', 'INTEGER');
        await this.ensureColumn('disparos', 'attend', 'INTEGER DEFAULT 0');
        await this.ensureColumn('disparos', 'tag', 'TEXT');
        await this.ensureColumn('disparos', 'kind', 'TEXT'); // vazio: disparo do dono; 'prospect': a prospecção
        await this.ensureColumn('disparos', 'plan', 'TEXT');
        await this.ensureColumn('agent_queue', 'files', 'TEXT');
        await this.ensureColumn('agent_queue', 'task', 'TEXT'); // o que o dono pediu para esta conversa
        await this.ensureColumn('agent_queue', 'task_direct', 'INTEGER DEFAULT 0');
        await this.ensureColumn('followup_sequences', 'trigger_value', 'TEXT');
        await this.ensureColumn('followup_steps', 'delay_min', 'INTEGER');
        await this.ensureColumn('followup_steps', 'delay_max', 'INTEGER');
        await this.ensureColumn('followup_steps', 'is_random_delay', 'INTEGER DEFAULT 0');
        await this.ensureColumn('scheduling_appointments', 'customer_cpf', 'TEXT');
        await this.ensureColumn('scheduling_appointments', 'address', 'TEXT');
        await this.ensureColumn('sessions', 'company_id', 'TEXT');
        await this.ensureColumn('quick_reply_categories', 'company_id', 'TEXT');
        await this.ensureColumn('quick_replies', 'company_id', 'TEXT');

        // Sem a sessão, conversas do mesmo cliente com empresas diferentes se misturavam.
        if (await this.ensureColumn('messages', 'session_id', 'TEXT')) {
            await this.run(`UPDATE messages SET session_id = (
                SELECT MIN(l.session_id) FROM leads l WHERE l.chat_id = messages.chat_id
                HAVING COUNT(DISTINCT l.session_id) = 1)`);
        }

        for (const table of ['tasks', 'notifications', 'scheduling_availability']) await this.relaxCompanyId(table);

        const indexes = [
            'idx_messages_session_chat ON messages(session_id, chat_id, timestamp)',
            'idx_messages_wa ON messages(session_id, wa_id)',
            'idx_leads_session_chat ON leads(session_id, chat_id)',
            'idx_followup_jobs_due ON followup_jobs(status, next_run_at)',
            'idx_notifications_session ON notifications(session_id, is_read)',
            'idx_messages_time ON messages(session_id, timestamp)',
            'idx_disparo_wa ON disparo_contatos(wa_id)',
            'idx_disparo_chat ON disparo_contatos(chat_id)',
            'idx_order_items_order ON catalog_order_items(order_id)',
            'idx_tasks_session_chat ON tasks(session_id, chat_id)'
        ];
        for (const index of indexes) await this.run(`CREATE INDEX IF NOT EXISTS ${index}`);
    }


    prepare(sql) {
        const ready = this.statements?.get(sql);
        if (ready) return ready;
        const statement = this.db.prepare(sql);
        if (this.statements) {
            if (this.statements.size >= MAX_CACHED) this.statements.clear();
            this.statements.set(sql, statement);
        }
        return statement;
    }

    /** Quantas linhas já mudaram desde que o programa abriu: se o número é o mesmo, nada mudou. */
    changes() {
        return Number(this.prepare('SELECT total_changes() AS n').get().n);
    }

    async run(sql, params = []) {
        const { lastInsertRowid, changes } = this.prepare(sql).run(...bind(params));
        return { id: Number(lastInsertRowid), changes: Number(changes) };
    }

    async get(sql, params = []) {
        const row = this.prepare(sql).get(...bind(params));
        return row && { ...row };
    }

    async all(sql, params = []) {
        return this.prepare(sql).all(...bind(params)).map((row) => ({ ...row }));
    }

    async close() {
        this.statements = null;
        this.db.close();
    }
}

module.exports = new Database();
