/** Nota do atendimento: algumas horas depois da última resposta, pergunta de 1 a 5. */
const db = require('../db/database');
const pacing = require('./pacingService');
const notificationService = require('./notificationService');
const { publish } = require('./events');
const { fill } = require('../utils/fill');

const HOUR = 3600000;
const ANSWER_WITHIN = 48 * HOUR;
const ASK_AGAIN = 30 * 24 * HOUR;
const LOW = 3;

// "5", "nota 4", "5 estrelas", "5, ótimo atendimento". "2 pizzas" não é nota.
const SCORE = /^\s*(?:nota\s*:?\s*)?([1-5])\s*(?:estrelas?)?[\s,.!:-]*(?:(?:foi |muito |super )*(?:b[oa]a?m?|[oó]tim[oa]|excelente|perfeit[oa]|maravilhos[oa]|gostei|adorei|ruim|p[eé]ssim[oa]|regular|obrigad[oa]|parab[eé]ns)(?![a-zà-ú]).{0,80})?$/i;

/** Só responde com um agradecimento quando a mensagem é mesmo a nota. */
async function answer(sessionId, chatId, text, name) {
    const score = Number(String(text || '').match(SCORE)?.[1]);
    if (!score) return null;
    const open = await db.get('SELECT id FROM ratings WHERE session_id = ? AND chat_id = ? AND score IS NULL AND asked_at > ? ORDER BY asked_at DESC LIMIT 1', [
        sessionId, chatId, Date.now() - ANSWER_WITHIN
    ]);
    if (!open) return null;
    // Depois da pergunta já veio outra conversa? Então "2" pode ser a resposta de outra coisa.
    const later = await db.get(
        `SELECT COUNT(*) AS n FROM messages WHERE session_id = ? AND chat_id = ? AND source IS NULL AND id > (
            SELECT MAX(id) FROM messages WHERE session_id = ? AND chat_id = ? AND source = 'nota')`,
        [sessionId, chatId, sessionId, chatId]
    );
    if (later.n > 1) return null;
    await db.run('UPDATE ratings SET score = ?, answered_at = ? WHERE id = ?', [score, Date.now(), open.id]);
    publish('rating', sessionId, chatId, { score });
    if (score > LOW) return 'Obrigado pela avaliação!';
    await notificationService.create(sessionId, 'rating', `${name || chatId.split('@')[0]} deu nota ${score} para o atendimento.`, chatId);
    return 'Obrigado por avisar. Se quiser, conte o que faltou: a mensagem vai direto para a equipe.';
}

/** Conversas que terminaram há pouco e merecem a pergunta. */
async function askDue(chatService, manager, now = Date.now()) {
    for (const [sessionId, { config, connection }] of manager.sessions) {
        const { enabled, hours = 3, text } = config.rating || {};
        if (!enabled || !text || !connection.isConnected) continue;
        const rows = await db.all(
            `SELECT l.chat_id, l.name FROM leads l
             WHERE l.session_id = ? AND l.last_message_from = 'bot' AND l.last_update BETWEEN ? AND ?
               AND COALESCE(l.opted_out, 0) = 0 AND l.needs_human_since IS NULL AND l.chat_id LIKE '%@s.whatsapp.net'
               AND NOT EXISTS (SELECT 1 FROM ratings r WHERE r.session_id = l.session_id AND r.chat_id = l.chat_id AND r.asked_at > ?)
               AND (SELECT COUNT(*) FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id AND m.role = 'user' AND m.timestamp > ?) >= 2
               AND EXISTS (SELECT 1 FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id AND m.author IN ('muse', 'dono') AND m.timestamp > ?)
             ORDER BY l.last_update LIMIT 3`,
            [sessionId, now - (hours + 24) * HOUR, now - hours * HOUR, now - ASK_AGAIN, now - (hours + 48) * HOUR, now - (hours + 48) * HOUR]
        );
        for (const lead of rows) {
            if (!(await pacing.check(sessionId, config)).ok) break;
            // Grava antes de enviar: se algo falhar no meio, ninguém recebe a pergunta duas vezes.
            await db.run('INSERT INTO ratings (session_id, chat_id, asked_at) VALUES (?, ?, ?)', [sessionId, lead.chat_id, now]);
            const body = fill(text, { name: lead.name, phone: lead.chat_id.split('@')[0] });
            await chatService.sendText(sessionId, lead.chat_id, body, 'sistema', manager, { source: 'nota' });
            await pacing.record(sessionId);
        }
    }
}

module.exports = { answer, askDue, SCORE };
