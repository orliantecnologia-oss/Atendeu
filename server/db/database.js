const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');
require('../config');

const DB_PATH = process.env.USER_DATA_PATH
    ? path.join(process.env.USER_DATA_PATH, 'database.sqlite')
    : path.join(__dirname, '../../database.sqlite');

console.log('[Database] Path:', DB_PATH);

// Garante que o diretorio do banco existe
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
    console.log('[Database] Criando diretorio:', dbDir);
    try {
        fs.mkdirSync(dbDir, { recursive: true });
    } catch (e) {
        console.error('[Database] Erro ao criar diretorio:', e);
    }
}

class Database {
    constructor() {
        this.path = DB_PATH;
        // Quem usa o banco na inicialização deve aguardar db.ready.
        this.ready = new Promise((resolve, reject) => {
            this.db = new sqlite3.Database(DB_PATH, (err) => (err ? reject(err) : resolve()));
        }).then(() => this.initialize());
        this.ready.catch((err) => console.error('[Database] Falha na inicialização:', err.message));
    }

    async initialize() {
        await this.run('PRAGMA journal_mode = WAL');
        await this.run('PRAGMA busy_timeout = 5000');
        await this.createTables();
        await this.runMigrations();
        await this.run('PRAGMA foreign_keys = ON');
        await this.seedAdminSettings();
        await this.seedQuickReplyCategories();
        console.log('[Database] Pronto.');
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
            `CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                name TEXT NOT NULL,
                email TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT DEFAULT 'admin',
                created_at INTEGER,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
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
            `CREATE TABLE IF NOT EXISTS quick_reply_media (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                reply_id INTEGER NOT NULL,
                type TEXT NOT NULL,
                file_path TEXT NOT NULL,
                file_name TEXT NOT NULL,
                mime_type TEXT,
                file_size INTEGER,
                created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
                FOREIGN KEY (reply_id) REFERENCES quick_replies(id) ON DELETE CASCADE
            )`,
            `CREATE INDEX IF NOT EXISTS idx_quick_replies_category ON quick_replies(category_id)`,
            `CREATE INDEX IF NOT EXISTS idx_quick_replies_session ON quick_replies(session_id)`,
            `CREATE INDEX IF NOT EXISTS idx_quick_reply_media_reply ON quick_reply_media(reply_id)`,
            `CREATE TABLE IF NOT EXISTS broadcast_campaigns (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                session_id TEXT,
                name TEXT,
                audience TEXT,
                message_config TEXT,
                options TEXT,
                stats TEXT,
                status TEXT,
                current_index INTEGER,
                created_at INTEGER,
                updated_at INTEGER,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`,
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
            `CREATE TABLE IF NOT EXISTS admin_settings (
                key TEXT PRIMARY KEY,
                value TEXT
            )`,
            `CREATE TABLE IF NOT EXISTS invoices (
                txid TEXT PRIMARY KEY,
                company_id TEXT NOT NULL,
                plan_id TEXT NOT NULL,
                status TEXT DEFAULT 'pending',
                amount TEXT,
                created_at INTEGER
            )`,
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
            `CREATE TABLE IF NOT EXISTS ai_usage (
                session_id TEXT NOT NULL,
                day TEXT NOT NULL,
                purpose TEXT NOT NULL,
                calls INTEGER DEFAULT 0,
                tokens_in INTEGER DEFAULT 0,
                tokens_out INTEGER DEFAULT 0,
                cost REAL DEFAULT 0,
                unpriced INTEGER DEFAULT 0,
                PRIMARY KEY (session_id, day, purpose)
            )`,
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
            `CREATE TABLE IF NOT EXISTS broadcast_scripts (
                id TEXT PRIMARY KEY,
                company_id TEXT,
                session_id TEXT,
                name TEXT NOT NULL,
                sequence_data TEXT NOT NULL,
                created_at INTEGER,
                FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
            )`
        ];

        for (const schema of schemas) await this.run(schema);
    }

    async seedAdminSettings() {
        const defaults = {
            efipay_client_id: '',
            efipay_client_secret: '',
            efipay_sandbox: 'true',
            efipay_pix_key: '',
            efipay_account_id: '',
            efipay_card_active: 'false',
            efipay_cert_file: 'certificado_producao.p12',
            price_monthly: '97.00',
            price_semiannual: '297.00',
            price_annual: '497.00'
        };
        for (const [key, value] of Object.entries(defaults)) {
            await this.run('INSERT OR IGNORE INTO admin_settings (key, value) VALUES (?, ?)', [key, value]);
        }
        // O envio de certificado sempre gravou certificado_producao.p12, mas o padrão apontava para outro nome.
        await this.run(
            "UPDATE admin_settings SET value = 'certificado_producao.p12' WHERE key = 'efipay_cert_file' AND value = 'certificado_efi.p12'"
        );
    }

    async ensureColumn(table, column, definition) {
        const columns = await this.all(`PRAGMA table_info(${table})`);
        if (columns.some((c) => c.name === column)) return false;
        await this.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
        console.log(`[Migration] ${table}.${column} adicionada.`);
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
        await this.ensureColumn('messages', 'source', 'TEXT');
        await this.ensureColumn('followup_sequences', 'trigger_value', 'TEXT');
        await this.ensureColumn('followup_steps', 'delay_min', 'INTEGER');
        await this.ensureColumn('followup_steps', 'delay_max', 'INTEGER');
        await this.ensureColumn('followup_steps', 'is_random_delay', 'INTEGER DEFAULT 0');
        await this.ensureColumn('scheduling_appointments', 'customer_cpf', 'TEXT');
        await this.ensureColumn('scheduling_appointments', 'address', 'TEXT');
        await this.ensureColumn('sessions', 'company_id', 'TEXT');
        await this.ensureColumn('quick_reply_categories', 'company_id', 'TEXT');
        await this.ensureColumn('quick_replies', 'company_id', 'TEXT');
        await this.ensureColumn('invoices', 'amount', 'TEXT');

        // Sem a sessão, conversas do mesmo cliente com empresas diferentes se misturavam.
        if (await this.ensureColumn('messages', 'session_id', 'TEXT')) {
            await this.run(`UPDATE messages SET session_id = (
                SELECT MIN(l.session_id) FROM leads l WHERE l.chat_id = messages.chat_id
                HAVING COUNT(DISTINCT l.session_id) = 1)`);
        }

        for (const table of ['tasks', 'notifications', 'scheduling_availability']) await this.relaxCompanyId(table);

        const indexes = [
            'idx_messages_session_chat ON messages(session_id, chat_id, timestamp)',
            'idx_leads_session_chat ON leads(session_id, chat_id)',
            'idx_followup_jobs_due ON followup_jobs(status, next_run_at)',
            'idx_notifications_session ON notifications(session_id, is_read)',
            'idx_broadcast_session ON broadcast_campaigns(session_id, created_at)',
            'idx_order_items_order ON catalog_order_items(order_id)',
            'idx_tasks_session_chat ON tasks(session_id, chat_id)'
        ];
        for (const index of indexes) await this.run(`CREATE INDEX IF NOT EXISTS ${index}`);
    }

    async seedQuickReplyCategories() {
        const { count } = await this.get('SELECT COUNT(*) AS count FROM quick_reply_categories');
        if (count > 0) return;
        const defaults = [
            ['Saudações', 'waving_hand', '#3B82F6'],
            ['FAQ', 'help', '#8B5CF6'],
            ['Vendas', 'shopping_cart', '#10B981'],
            ['Suporte', 'support_agent', '#F59E0B'],
            ['Despedidas', 'thumb_up', '#EF4444'],
            ['Geral', 'chat', '#6B7280']
        ];
        for (const [order, [name, icon, color]] of defaults.entries()) {
            await this.run(
                'INSERT INTO quick_reply_categories (name, icon, color, display_order) VALUES (?, ?, ?, ?)',
                [name, icon, color, order]
            );
        }
    }

    // Promisified Helper Methods
    run(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.run(sql, params, function (err) {
                if (err) reject(err);
                else resolve({ id: this.lastID, changes: this.changes });
            });
        });
    }

    get(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.get(sql, params, (err, row) => {
                if (err) reject(err);
                else resolve(row);
            });
        });
    }

    all(sql, params = []) {
        return new Promise((resolve, reject) => {
            this.db.all(sql, params, (err, rows) => {
                if (err) reject(err);
                else resolve(rows);
            });
        });
    }

    close() {
        return new Promise((resolve, reject) => {
            this.db.close((err) => {
                if (err) {
                    console.error('[Database] Erro ao fechar:', err.message);
                    reject(err);
                } else {
                    console.log('[Database] Conexão fechada.');
                    resolve();
                }
            });
        });
    }
}

module.exports = new Database();
