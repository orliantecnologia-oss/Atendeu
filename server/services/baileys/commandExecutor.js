/** Executa os comandos que o Muse anexa à resposta (veja ai/commands). */
const orderService = require('../orderService');
const catalogService = require('../catalogService');
const crmService = require('../crmService');
const chatHistory = require('../storage/chatHistory');
const followupService = require('../followupService');
const schedulingService = require('../schedulingService');
const scheduledService = require('../scheduledService');
const notificationService = require('../notificationService');
const notesService = require('../notesService');
const learningService = require('../learningService');
const { publish } = require('../events');
const { parseLocal } = require('../../utils/dates');
const { describeMoment } = require('../../utils/schedule');
const { staticPixPayload } = require('../../utils/pix');
const { moneyIn } = require('../ai/guardrails');

const SENTIMENTS = ['happy', 'neutral', 'angry', 'interested'];
const TEMPERATURES = ['cold', 'warm', 'hot'];

/** Procura no catálogo da própria sessão. O preço vem sempre daqui, nunca do Muse. */
async function findProduct(sessionId, ref) {
    if (!ref) return null;
    const products = await catalogService.getAvailableProducts(sessionId);
    const term = ref.toLowerCase();
    return products.find((p) => p.id === ref) || products.find((p) => p.name.toLowerCase().includes(term)) || null;
}

const amount = (raw) => {
    const [value] = moneyIn(`R$ ${String(raw || '').replace(/^\s*R\$\s*/i, '')}`);
    return value > 0 && value < 1e9 ? value : undefined;
};

const handlers = {
    async AGENDAR(p, { chatId, pushName, config }) {
        if (!config.schedulingEnabled) return;
        const start = parseLocal(p.data, p.hora);
        if (start < Date.now()) return 'Esse horário já passou. Pode escolher outro?';
        const name = p.nome || pushName || 'Contato';
        try {
            await schedulingService.createAppointment({
                sessionId: config.id,
                chatId,
                customerName: name,
                customerPhone: chatId.split('@')[0],
                customerCpf: p.cpf,
                address: p.endereco,
                serviceName: p.servico,
                startTime: start,
                endTime: start + (config.serviceMinutes || 60) * 60000,
                notes: 'Marcado pelo Muse'
            });
        } catch (err) {
            if (err.code === 'CONFLICT') return 'Esse horário acabou de ser ocupado. Pode escolher outro?';
            throw err;
        }
        await notificationService.create(config.id, 'appointment', `${name} marcou ${p.servico || 'um horário'} para ${describeMoment(start)}.`, chatId);
    },

    async CONFIRMAR_AGENDAMENTO(_, { chatId, config }) {
        const [next] = await schedulingService.upcoming(config.id, chatId);
        if (next) await schedulingService.updateAppointment(config.id, next.id, { status: 'confirmado_contato' });
    },

    async CANCELAR_AGENDAMENTO(p, { chatId, pushName, config }) {
        const list = await schedulingService.upcoming(config.id, chatId);
        const wanted = p.data ? list.find((a) => a.start_time === safeDate(p.data, p.hora)) : list.length === 1 ? list[0] : null;
        if (!wanted) return;
        await schedulingService.updateAppointment(config.id, wanted.id, { status: 'cancelled' });
        await notificationService.create(config.id, 'appointment', `${wanted.customer_name || pushName || 'Um contato'} desmarcou ${describeMoment(wanted.start_time)}.`, chatId);
    },

    async ADD_CART(p, { chatId, pushName, config }) {
        const product = await findProduct(config.id, p.id);
        if (!product) return;
        const order = await orderService.getOrCreateActiveOrder(config.id, chatId, pushName);
        const quantity = Math.min(Math.max(parseInt(p.qty, 10) || 1, 1), 999);
        await orderService.addItem(order.id, { product_id: product.id, product_name: product.name, quantity, unit_price: product.price });
    },

    async REMOVE_CART(p, { chatId, config }) {
        const name = p.nome || p.id;
        const order = await orderService.getActiveOrder(config.id, chatId);
        if (order && name) await orderService.removeItemByName(order.id, name);
    },

    async CONFIRM_ORDER(p, { chatId, pushName, config }) {
        const active = await orderService.getActiveOrder(config.id, chatId);
        if (!active?.items.length) return;
        await orderService.confirmOrder(active.id, { delivery_address: p.address, payment_method: p.payment });
        await notificationService.create(config.id, 'order', `Novo pedido confirmado de ${pushName || 'Contato'}`, chatId);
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
            name: p.name || undefined,
            email: /^\S+@\S+\.\S+$/.test(p.email || '') ? p.email : undefined,
            temperature: TEMPERATURES.includes(p.temp) ? p.temp : undefined,
            summary: p.summary || undefined,
            value: amount(p.value)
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
        await notificationService.addTask(config.id, chatId, p.text.slice(0, 200), due);
    },

    /** "Me chama amanhã às 10h": o Muse escreve de novo na hora combinada. */
    async RETOMAR(p, { chatId, config }) {
        const at = safeDate(p.data, p.hora || '09:00');
        if (!at || at < Date.now()) return;
        await scheduledService.create(config.id, chatId, { kind: 'pedido', content: `Retome a conversa, como combinado${p.motivo ? `: ${p.motivo}` : '.'}`, runAt: at });
    },

    async OUVI(p, { chatId, config }) {
        await chatHistory.transcribe(config.id, chatId, p.id, p.text);
    },

    async PAUSE_BOT(p, { chatId, pushName, config }) {
        await crmService.setBotPaused(config.id, chatId, true, { waiting: true });
        await learningService.log(config.id, chatId, 'handoff');
        publish('human_requested', config.id, chatId, { reason: p.reason });
        await notificationService.create(config.id, 'human_request', `${pushName || 'Um contato'} precisa de você: ${p.reason || 'o Muse pediu ajuda'}`, chatId);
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
        const total = order?.total > 0 ? order.total : product?.price;
        if (!(total > 0)) return;
        const code = staticPixPayload({ key: config.efipay_pix_key, amount: total, name: config.pixName || config.businessName || config.signature });
        const caption = `PIX de R$ ${total.toFixed(2).replace('.', ',')}. Escaneie o QR Code ou copie o código da próxima mensagem.`;
        await sock.sendMessage(chatId, { image: await require('qrcode').toBuffer(code, { width: 512, margin: 2 }), caption });
        await chatHistory.addMessage(config.id, chatId, 'assistant', `[Imagem] ${caption}`);
        await say(code);
    }
};

function safeDate(date, time = '00:00') {
    try {
        return parseLocal(date, time);
    } catch {
        return null;
    }
}

/** Executa os comandos e devolve avisos que precisam chegar ao contato. */
async function executeCommands(commands, context) {
    const notices = [];
    for (const { name, params } of commands) {
        try {
            const notice = await handlers[name](params, context);
            if (notice) notices.push(notice);
        } catch (err) {
            console.error(`[Comando do Muse] ${name} falhou:`, err.message);
        }
    }
    return notices;
}

module.exports = { executeCommands, findProduct, HANDLED: Object.keys(handlers) };
