const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const net = require('net');
const db = require('../db/database');
const { requireAuth } = require('../middleware/tenant');
const masterAdminOnly = require('../middleware/admin');
const { isPrivateAddress } = require('../utils/netGuard');
const { CERTS_DIR } = require('../config');

module.exports = (sessionManager) => {
    const router = express.Router();
    router.use(requireAuth, masterAdminOnly);

    // O ip-api gratuito só atende em HTTP, que o navegador bloqueia numa página HTTPS.
    router.get('/geo/:ip', async (req, res) => {
        if (!net.isIP(req.params.ip) || isPrivateAddress(req.params.ip)) return res.json({ location: null });
        try {
            const reply = await fetch(`http://ip-api.com/json/${req.params.ip}?fields=status,city,regionName,country`, {
                signal: AbortSignal.timeout(5000)
            });
            const data = await reply.json();
            res.json({ location: data.status === 'success' ? `${data.city}, ${data.regionName} - ${data.country}` : null });
        } catch {
            res.json({ location: null });
        }
    });

    // Configuração do Multer para Certificado Efí (.p12)
    const storage = multer.diskStorage({
        destination: (req, file, cb) => {
            fs.mkdirSync(CERTS_DIR, { recursive: true });
            cb(null, CERTS_DIR);
        },
        filename: (req, file, cb) => {
            // Usa o nome do arquivo de certificado configurado no banco, ou o padrão de produção
            cb(null, 'certificado_producao.p12');
        }
    });

    const upload = multer({
        storage,
        limits: { fileSize: 1024 * 1024 },
        fileFilter: (req, file, cb) => {
            if (path.extname(file.originalname).toLowerCase() === '.p12') {
                cb(null, true);
            } else {
                cb(new Error('Apenas arquivos .p12 são permitidos.'));
            }
        }
    });

    // company_id nunca foi gravado na maioria das tabelas; a exclusão precisa seguir as sessões.
    const SESSION_TABLES = [
        'messages',
        'leads',
        'kanban_columns',
        'followup_jobs',
        'followup_sequences',
        'broadcast_campaigns',
        'broadcast_scripts',
        'catalog_orders',
        'catalog_products',
        'catalog_categories',
        'scheduling_appointments',
        'scheduling_availability',
        'tasks',
        'notifications',
        'contact_notes',
        'ai_gaps',
        'ai_events',
        'ai_usage',
        'proactive_sends',
        'suppressed_contacts',
        'automations',
        'automation_runs'
    ];

    async function deleteCompanyData(companyId) {
        const sessions = await db.all('SELECT id FROM sessions WHERE company_id = ?', [companyId]);
        for (const { id } of sessions) {
            await sessionManager.deleteSession(id);
            for (const table of SESSION_TABLES) await db.run(`DELETE FROM ${table} WHERE session_id = ?`, [id]);
        }
        await db.run('DELETE FROM quick_replies WHERE company_id = ?', [companyId]);
        await db.run('DELETE FROM users WHERE company_id = ?', [companyId]);
        await db.run('DELETE FROM companies WHERE id = ?', [companyId]);
    }

    // ======================================
    // LISTAGEM DE ASSINANTES (COMPANIES)
    // ======================================
    router.get('/companies', async (req, res) => {
        try {
            const companies = await db.all(`
            SELECT c.*, u.name as admin_name, u.email as admin_email 
            FROM companies c 
            LEFT JOIN users u ON u.company_id = c.id AND u.role = 'admin'
            ORDER BY c.created_at DESC
        `);
            res.json(companies);
        } catch (err) {
            console.error('[Admin] Erro ao buscar empresas:', err);
            res.status(500).json({ error: 'Erro interno ao listar empresas.' });
        }
    });

    // ======================================
    // MÉTRICAS GERAIS (STATS)
    // ======================================
    router.get('/metrics', async (req, res) => {
        try {
            const totalCompanies = await db.get('SELECT COUNT(*) as count FROM companies');
            const activeCompanies = await db.get("SELECT COUNT(*) as count FROM companies WHERE status = 'active'");
            const trialCompanies = await db.get("SELECT COUNT(*) as count FROM companies WHERE plan_id = 'trial'");
            const bannedCompanies = await db.get("SELECT COUNT(*) as count FROM companies WHERE status = 'banned'");

            // Distribuição de Planos
            const plans = await db.all('SELECT plan_id, COUNT(*) as count FROM companies GROUP BY plan_id');

            // Faturamento Estimado Dinâmico
            const settingsRows = await db.all("SELECT * FROM admin_settings WHERE key LIKE 'price_%'");
            const dynamicPrices = settingsRows.reduce(
                (acc, curr) => {
                    const planKey = curr.key.replace('price_', '');
                    acc[planKey] = parseFloat(curr.value) || 0;
                    return acc;
                },
                { monthly: 97, semiannual: 297, annual: 497 }
            );

            const revenue = plans.reduce((acc, curr) => {
                return acc + (dynamicPrices[curr.plan_id] || 0) * curr.count;
            }, 0);

            // Usuários recentes (últimas 24 horas)
            const oneDayAgo = Date.now() - 1 * 24 * 60 * 60 * 1000;
            const recentSignups = await db.get('SELECT COUNT(*) as count FROM companies WHERE created_at > ?', [
                oneDayAgo
            ]);

            res.json({
                total: totalCompanies.count,
                active: activeCompanies.count,
                trial: trialCompanies.count,
                banned: bannedCompanies.count,
                revenue,
                recentSignups: recentSignups.count,
                planDistribution: plans
            });
        } catch (err) {
            console.error('[Admin Metrics] Erro:', err);
            res.status(500).json({ error: 'Erro ao consolidar métricas.' });
        }
    });

    // ======================================
    // AÇÕES CONTRA ASSINANTES (Ban, Extend, etc)
    // ======================================
    router.post('/companies/:id/action', async (req, res) => {
        try {
            const { id } = req.params;
            const { action, daysToAdd } = req.body;

            const company = await db.get('SELECT * FROM companies WHERE id = ?', [id]);
            if (!company) return res.status(404).json({ error: 'Empresa não encontrada.' });

            if (action === 'ban') {
                await db.run('UPDATE companies SET status = ? WHERE id = ?', ['banned', id]);
                return res.json({ success: true, message: 'Conta banida com sucesso.' });
            }

            if (action === 'unban') {
                await db.run('UPDATE companies SET status = ? WHERE id = ?', ['active', id]);
                return res.json({ success: true, message: 'Conta reativada com sucesso.' });
            }

            if (action === 'extend_trial') {
                const addMs = (daysToAdd || 30) * 24 * 60 * 60 * 1000;
                const currentEnd = company.trial_ends_at < Date.now() ? Date.now() : company.trial_ends_at;
                const newEnd = currentEnd + addMs;

                await db.run('UPDATE companies SET trial_ends_at = ? WHERE id = ?', [newEnd, id]);
                return res.json({ success: true, message: `Acesso estendido em ${daysToAdd || 30} dias.` });
            }

            if (action === 'delete') {
                if (id === req.user.companyId)
                    return res.status(400).json({ error: 'Você não pode excluir a própria empresa.' });
                await deleteCompanyData(id);
                return res.json({ success: true, message: 'Empresa e todos os dados dela foram excluídos.' });
            }

            res.status(400).json({ error: 'Ação Desconhecida' });
        } catch (err) {
            console.error('[Admin] Erro na ação:', err);
            res.status(500).json({ error: 'Erro interno ao aplicar ' + req.body.action });
        }
    });

    // ======================================
    // RENOVAÇÃO MANUAL DE ACESSO
    // ======================================
    router.post('/renew-license', async (req, res) => {
        try {
            const { company_id, days } = req.body;
            if (!company_id || !days) return res.status(400).json({ error: 'Dados incompletos.' });

            const company = await db.get('SELECT trial_ends_at FROM companies WHERE id = ?', [company_id]);
            if (!company) return res.status(404).json({ error: 'Empresa não encontrada.' });

            const total = Number.parseInt(days, 10);
            if (!(total > 0 && total <= 3650)) return res.status(400).json({ error: 'Quantidade de dias inválida.' });
            const msToAdd = total * 24 * 60 * 60 * 1000;
            const currentEnd = company.trial_ends_at < Date.now() ? Date.now() : company.trial_ends_at;
            const newEnd = currentEnd + msToAdd;

            await db.run('UPDATE companies SET trial_ends_at = ?, status = ? WHERE id = ?', [
                newEnd,
                'active',
                company_id
            ]);

            res.json({ success: true, message: `Licença renovada por ${days} dias.` });
        } catch (err) {
            console.error('[Admin Renew] Erro:', err);
            res.status(500).json({ error: 'Erro ao renovar licença.' });
        }
    });

    // ======================================
    // CONFIGURAÇÕES GLOBAIS (Efí Pay, etc)
    // ======================================
    router.get('/settings', async (req, res) => {
        try {
            const settings = await db.all('SELECT * FROM admin_settings');
            // Converter array de {key, value} para objeto
            const config = settings.reduce((acc, curr) => {
                acc[curr.key] = curr.value;
                return acc;
            }, {});
            res.json(config);
        } catch (err) {
            res.status(500).json({ error: 'Erro ao buscar configurações.' });
        }
    });

    router.post('/settings', async (req, res) => {
        try {
            const { settings } = req.body; // { key1: val1, key2: val2 }
            if (!settings) return res.status(400).json({ error: 'Settings missing' });

            for (const [key, value] of Object.entries(settings)) {
                if (!/^(efipay|price)_[a-z_]+$/.test(key))
                    return res.status(400).json({ error: `Configuração desconhecida: ${key}` });
                if (key.startsWith('price_') && !/^\d+(\.\d{1,2})?$/.test(String(value))) {
                    return res.status(400).json({ error: 'Preço inválido. Use o formato 97.00.' });
                }
                await db.run('INSERT OR REPLACE INTO admin_settings (key, value) VALUES (?, ?)', [key, String(value)]);
            }

            res.json({ success: true, message: 'Configurações salvas com sucesso.' });
        } catch (err) {
            res.status(500).json({ error: 'Erro ao salvar configurações.' });
        }
    });

    router.post('/settings/certificate', (req, res) => {
        upload.single('certificate')(req, res, (err) => {
            if (err) {
                return res.status(400).json({ error: err.message });
            }
            res.json({ success: true, message: 'Certificado enviado com sucesso.' });
        });
    });

    return router;
};
