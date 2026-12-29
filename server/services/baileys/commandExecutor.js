const path = require('path');
const fs = require('fs');
const db = require('../../db/database');
const orderService = require('../orderService');
const catalogService = require('../catalogService');
const crmService = require('../crmService');
const followupService = require('../followupService');
const schedulingService = require('../schedulingService');
const notificationService = require('../notificationService');
const notesService = require('../notesService');
const learningService = require('../learningService');
const { publish } = require('../events');
const { parseLocal } = require('../../utils/dates');
const { staticPixPayload } = require('../../utils/pix');
const { CERTS_DIR } = require('../../config');

const SENTIMENTS = ['happy', 'neutral', 'angry', 'interested'];
const TEMPERATURES = ['cold', 'warm', 'hot'];

/** Procura no catálogo da própria sessão. O preço vem sempre daqui, nunca da IA. */
async function findProduct(sessionId, ref) {
    if (!ref) return null;
    const products = await catalogService.getAvailableProducts(sessionId);
    const term = ref.toLowerCase();
    return products.find((p) => p.id === ref) || products.find((p) => p.name.toLowerCase().includes(term)) || null;
}

async function createEfiCharge(config, amount, description) {
    const { EfiPay } = require('sdk-node-apis-efi');
    const own = path.join(CERTS_DIR, `${config.id}.p12`);
    const efi = new EfiPay({
        sandbox: config.efipay_sandbox === true || config.efipay_sandbox === 'true',
        client_id: config.efipay_client_id,
        client_secret: config.efipay_client_secret,
        certificate: fs.existsSync(own) ? own : path.join(CERTS_DIR, 'certificado_producao.p12')
    });
    const charge = await efi.pixCreateImmediateCharge({
        calendario: { expiracao: 3600 },
        valor: { original: amount.toFixed(2) },
        chave: config.efipay_pix_key,
        infoAdicionais: [{ nome: 'Pedido', valor: description.slice(0, 200) }]
    });
    return charge.pixCopiaECola || (await efi.pixGenerateQRCode({ id: charge.loc.id })).qrcode;
}

const handlers = {
    async AGENDAR(p, { chatId, pushName, config }) {
        if (!config.schedulingEnabled) return;
        const start = parseLocal(p.data, p.hora);
        if (start < Date.now()) return 'Esse horário já passou. Pode escolher outro?';
        try {
            await schedulingService.createAppointment({
                sessionId: config.id,
                chatId,
                customerName: p.nome || pushName || 'Cliente',
                customerPhone: chatId.split('@')[0],
                customerCpf: p.cpf,
                address: p.endereco,
                serviceName: p.servico,
                startTime: start,
                endTime: start + 60 * 60000,
                notes: 'Agendado pela IA'
            });
        } catch (err) {
            if (err.code === 'CONFLICT') return 'Esse horário acabou de ser ocupado. Pode escolher outro?';
            throw err;
        }
        await notificationService.create(config.id, 'appointment', `Novo agendamento: ${p.servico || 'Consulta'} para ${p.nome || pushName || 'Cliente'}`);
    },

    async ADD_CART(p, { chatId, pushName, config }) {
        const product = await findProduct(config.id, p.id);
        if (!product) return;
        const order = await orderService.getOrCreateActiveOrder(config.id, chatId, pushName);
        const quantity = Math.min(Math.max(parseInt(p.qty, 10) || 1, 1), 999);
        await orderService.addItem(order.id, {
            product_id: product.id,
            product_name: product.name,
            quantity,
            unit_price: product.price
        });
    },

    async REMOVE_CART(p, { chatId, config }) {
        const name = p.nome || p.id;
        const order = await orderService.getActiveOrder(config.id, chatId);
        if (order && name) await orderService.removeItemByName(order.id, name);
    },

    async CONFIRM_ORDER(p, { chatId, pushName, config, io }) {
        const active = await orderService.getActiveOrder(config.id, chatId);
        if (!active?.items.length) return;
        const order = await orderService.confirmOrder(active.id, { delivery_address: p.address, payment_method: p.payment });
        await notificationService.create(config.id, 'order', `Novo pedido confirmado de ${pushName || 'Cliente'}`);
        io.emit('newOrder', { sessionId: config.id, order });
    },

    async CANCEL_ORDER(_, { chatId, config }) {
        const order = await orderService.getActiveOrder(config.id, chatId);
        if (order) await orderService.updateStatus(order.id, 'cancelled');
    },

    async MOVE_LEAD(p, { chatId, config }) {
        const columns = await crmService.getColumns(config.id);
        if (columns.some((c) => c.id === p.col_id)) await crmService.updateLeadStatus(config.id, chatId, p.col_id);
    },

    async UPDATE_LEAD(p, { chatId, config }) {
        await crmService.updateLead(config.id, chatId, {
            name: p.name,
            email: /^\S+@\S+\.\S+$/.test(p.email || '') ? p.email : undefined,
            temperature: TEMPERATURES.includes(p.temp) ? p.temp : undefined,
            summary: p.summary
        });
    },

    async TAG(p, { chatId, config }) {
        if (!p.name) return;
        if (p.action === 'remove') await crmService.removeTag(config.id, chatId, p.name);
        else await crmService.addTag(config.id, chatId, p.name);
    },

    async SENTIMENT(p, { chatId, config }) {
        if (SENTIMENTS.includes(p.sentiment)) await crmService.updateLead(config.id, chatId, { sentiment: p.sentiment });
    },

    async ENROLL(p, { chatId, config }) {
        const lead = await crmService.getLead(config.id, chatId);
        if (lead && p.seq_id) await followupService.enrollLead(config.id, lead.id, chatId, p.seq_id);
    },

    async REMINDER(p, { chatId, config }) {
        if (!p.text) return;
        const due = /^\d{4}-\d{2}-\d{2}$/.test(p.date || '') ? parseLocal(p.date, '09:00') : Date.now() + 86400000;
        await db.run(
            "INSERT INTO tasks (id, session_id, chat_id, title, due_date, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
            [`task_${require('crypto').randomUUID()}`, config.id, chatId, p.text, due, Date.now()]
        );
        await notificationService.create(config.id, 'reminder', `Novo lembrete: ${p.text}`);
    },

    async PAUSE_BOT(p, { chatId, pushName, config, io }) {
        await crmService.setBotPaused(config.id, chatId, true, { waiting: true });
        await learningService.log(config.id, chatId, 'handoff');
        publish('human_requested', config.id, chatId, { reason: p.reason });
        await notificationService.create(config.id, 'human_request', `Atenda ${pushName || 'o cliente'}: ${p.reason || 'a IA pediu ajuda'}`);
        io.emit('leadUpdated', { sessionId: config.id, lead: await crmService.getLead(config.id, chatId) });
    },

    async NOTE(p, { chatId, config }) {
        if (p.text) await notesService.add(config.id, chatId, p.text, 'ai');
    },

    async UNKNOWN(p, { chatId, config }) {
        await learningService.recordGap(config.id, chatId, p.question);
    },

    async AUTOPAY(p, { sock, chatId, config, say }) {
        if (!config.efipay_pix_key) return 'Vou pedir para um atendente enviar os dados de pagamento.';
        const order = await orderService.getActiveOrder(config.id, chatId);
        const product = await findProduct(config.id, p.product_id);
        const amount = order?.total > 0 ? order.total : product?.price;
        if (!(amount > 0)) return;
        const description = order?.total > 0 ? 'Pedido' : product.name;

        let code;
        if (config.efipay_client_id && config.efipay_client_secret) {
            code = await createEfiCharge(config, amount, description).catch((err) => {
                console.error(`[PIX] Efí indisponível na sessão ${config.id}, usando PIX estático:`, err.message);
            });
        }
        code ||= staticPixPayload({ key: config.efipay_pix_key, amount, name: config.pixName || config.signature || config.name });

        await sock.sendMessage(chatId, {
            image: await require('qrcode').toBuffer(code, { width: 512, margin: 2 }),
            caption: `PIX de R$ ${amount.toFixed(2)}. Escaneie o QR Code ou use o código da próxima mensagem.`
        });
        await say(code);
    }
};

/** Executa os comandos e devolve avisos que precisam chegar ao cliente. */
async function executeCommands(commands, context) {
    const notices = [];
    for (const { name, params } of commands) {
        try {
            const notice = await handlers[name](params, context);
            if (notice) notices.push(notice);
        } catch (err) {
            console.error(`[Autonomia] ${name} falhou:`, err.message);
        }
    }
    return notices;
}

module.exports = { executeCommands, findProduct };
