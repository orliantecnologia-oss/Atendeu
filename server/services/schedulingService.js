/** Agenda: expediente, horários marcados e lembretes. */
const { randomUUID } = require('crypto');
const db = require('../db/database');
const { publish } = require('./events');
const { localDate, localTime, WEEKDAYS } = require('../utils/dates');
const { fill } = require('../utils/fill');

const MIN = 60000;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const EDITABLE = ['customer_name', 'customer_phone', 'customer_cpf', 'address', 'service_name', 'start_time', 'end_time', 'notes', 'status'];
const STATUSES = ['confirmed', 'confirmado_contato', 'done', 'missed', 'cancelled'];
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });
const clip = (value, max) => String(value ?? '').trim().slice(0, max) || null;

// Há outro compromisso ativo neste intervalo? $1 bot, $2 fim, $3 início, $4 o próprio, ao remarcar.
const BUSY = `SELECT 1 FROM scheduling_appointments WHERE session_id = ? AND status != 'cancelled' AND start_time < ? AND end_time > ? AND id != ?`;

const schedulingService = {
    async setAvailability(sessionId, rules) {
        const clean = (Array.isArray(rules) ? rules : []).slice(0, 7).map((r) => {
            const rule = { day: Number(r.day_of_week), start: r.start_time, end: r.end_time, active: r.is_active === undefined || r.is_active ? 1 : 0 };
            if (!Number.isInteger(rule.day) || rule.day < 0 || rule.day > 6 || !TIME.test(rule.start) || !TIME.test(rule.end)) throw fail(400, 'Horário inválido.');
            if (rule.active && rule.end <= rule.start) throw fail(400, `${WEEKDAYS[rule.day]}: o fim precisa ser depois do início.`);
            return rule;
        });
        await db.run('DELETE FROM scheduling_availability WHERE session_id = ?', [sessionId]);
        for (const r of clean) {
            await db.run('INSERT INTO scheduling_availability (id, session_id, day_of_week, start_time, end_time, is_active) VALUES (?, ?, ?, ?, ?, ?)', [
                randomUUID(), sessionId, r.day, r.start, r.end, r.active
            ]);
        }
    },

    getAvailability: (sessionId) => db.all('SELECT day_of_week, start_time, end_time, is_active FROM scheduling_availability WHERE session_id = ? ORDER BY day_of_week', [sessionId]),

    // Aceita camelCase (Muse) e snake_case (painel).
    async createAppointment(data) {
        const sessionId = data.sessionId || data.session_id;
        const startTime = Number(data.startTime ?? data.start_time);
        const endTime = Number(data.endTime ?? data.end_time) || startTime + 60 * MIN;
        if (!sessionId || !(startTime > 0) || endTime <= startTime) throw fail(400, 'Data ou horário inválido.');
        const appointment = {
            id: `appt_${randomUUID()}`,
            session_id: sessionId,
            chat_id: data.chatId || data.chat_id || 'manual',
            customer_name: clip(data.customerName ?? data.customer_name, 80),
            customer_phone: clip(data.customerPhone ?? data.customer_phone, 30),
            customer_cpf: clip(data.customerCpf ?? data.customer_cpf, 20),
            address: clip(data.address, 200),
            service_name: clip(data.serviceName ?? data.service_name, 80) || 'Atendimento',
            start_time: startTime,
            end_time: endTime,
            status: 'confirmed',
            notes: clip(data.notes, 500) || '',
            created_at: Date.now()
        };
        const columns = Object.keys(appointment);
        // Verificação e gravação no mesmo comando: dois contatos não levam o mesmo horário.
        const { changes } = await db.run(
            `INSERT INTO scheduling_appointments (${columns.join(', ')}) SELECT ${columns.map(() => '?').join(', ')} WHERE NOT EXISTS (${BUSY})`,
            [...Object.values(appointment), sessionId, endTime, startTime, appointment.id]
        );
        if (!changes) throw fail(409, 'Este horário já está ocupado.', 'CONFLICT');
        publish('appointment_created', sessionId, appointment.chat_id, { appointmentId: appointment.id, service: appointment.service_name, start: startTime });
        return appointment;
    },

    async updateAppointment(sessionId, id, data) {
        const current = await db.get('SELECT * FROM scheduling_appointments WHERE id = ? AND session_id = ?', [id, sessionId]);
        if (!current) throw fail(404, 'Compromisso não encontrado.');
        if (data.status !== undefined && !STATUSES.includes(data.status)) throw fail(400, 'Situação inválida.');
        const next = { ...current, ...Object.fromEntries(EDITABLE.filter((f) => data[f] !== undefined).map((f) => [f, data[f]])) };
        if (!(next.start_time > 0) || next.end_time <= next.start_time) throw fail(400, 'Data ou horário inválido.');
        const moved = next.start_time !== current.start_time || next.end_time !== current.end_time || (current.status === 'cancelled' && next.status !== 'cancelled');
        if (moved && next.status !== 'cancelled' && (await db.get(BUSY, [sessionId, next.end_time, next.start_time, id]))) throw fail(409, 'Este horário já está ocupado.', 'CONFLICT');
        const fields = EDITABLE.filter((f) => data[f] !== undefined);
        // Remarcou: o lembrete volta a valer para a data nova.
        if (fields.length) await db.run(`UPDATE scheduling_appointments SET ${fields.map((f) => `${f} = ?`).join(', ')}${moved ? ', reminded_at = NULL' : ''} WHERE id = ?`, [...fields.map((f) => next[f]), id]);
        return next;
    },

    getAppointments: (sessionId, from, to) =>
        db.all('SELECT * FROM scheduling_appointments WHERE session_id = ? AND start_time >= ? AND start_time < ? ORDER BY start_time', [sessionId, from, to]),

    /** Os próximos horários de um contato. */
    upcoming: (sessionId, chatId) =>
        db.all("SELECT * FROM scheduling_appointments WHERE session_id = ? AND chat_id = ? AND status IN ('confirmed', 'confirmado_contato') AND start_time > ? ORDER BY start_time LIMIT 5", [
            sessionId, chatId, Date.now()
        ]),

    async getAvailableSlots(sessionId, date, minutes = 60) {
        // Sem o horário, 'AAAA-MM-DD' é lido como UTC e cai no dia anterior no Brasil.
        const day = new Date(`${date}T00:00:00`);
        const rule = await db.get('SELECT * FROM scheduling_availability WHERE session_id = ? AND day_of_week = ? AND is_active = 1', [sessionId, day.getDay()]);
        if (!rule) return [];
        const at = (time) => {
            const [h, m] = time.split(':').map(Number);
            return new Date(day).setHours(h, m, 0, 0);
        };
        const busy = await db.all("SELECT start_time, end_time FROM scheduling_appointments WHERE session_id = ? AND status != 'cancelled' AND start_time < ? AND end_time > ?", [
            sessionId, day.getTime() + 86400000, day.getTime()
        ]);
        const slots = [];
        for (let start = at(rule.start_time); start + minutes * MIN <= at(rule.end_time); start += minutes * MIN) {
            const end = start + minutes * MIN;
            if (start > Date.now() && !busy.some((a) => a.start_time < end && a.end_time > start)) slots.push({ start, end });
        }
        return slots;
    },

    /** Horários livres dos próximos dias, em texto, para o Muse não oferecer horário ocupado. */
    async describeNextSlots(sessionId, days = 7, minutes = 60) {
        const lines = [];
        for (let i = 0; i < days; i++) {
            const date = new Date();
            date.setDate(date.getDate() + i);
            const slots = await schedulingService.getAvailableSlots(sessionId, localDate(date), minutes);
            if (slots.length) lines.push(`${WEEKDAYS[date.getDay()]} ${localDate(date)}: ${slots.map((s) => localTime(new Date(s.start))).join(', ')}`);
        }
        return lines.join('\n') || 'Nenhum horário livre nos próximos dias.';
    },

    /** Lembra quem tem horário marcado. Quem marcou em cima da hora não precisa de lembrete. */
    async remindDue(chatService, manager, now = Date.now()) {
        for (const [sessionId, { config, connection }] of manager.sessions) {
            const { enabled, hours = 24, text } = config.reminders || {};
            if (!enabled || !text || !connection.isConnected) continue;
            const hour = new Date(now).getHours();
            if (hour < 7 || hour >= 22) continue; // ninguém quer ser acordado por um lembrete
            const due = await db.all(
                `SELECT * FROM scheduling_appointments WHERE session_id = ? AND status IN ('confirmed', 'confirmado_contato') AND reminded_at IS NULL
                 AND chat_id LIKE '%@s.whatsapp.net' AND start_time BETWEEN ? AND ? AND start_time - created_at > ? ORDER BY start_time LIMIT 5`,
                [sessionId, now + 10 * MIN, now + hours * 3600000, Math.min(hours, 3) * 3600000]
            );
            for (const a of due) {
                await db.run('UPDATE scheduling_appointments SET reminded_at = ? WHERE id = ?', [now, a.id]); // antes de enviar: nunca em dobro
                const start = new Date(a.start_time);
                const body = fill(text, {
                    name: a.customer_name,
                    phone: a.customer_phone || '',
                    vars: { servico: a.service_name, dia: `${WEEKDAYS[start.getDay()].toLowerCase()}, ${start.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}`, hora: localTime(start) }
                });
                await chatService.sendText(sessionId, a.chat_id, body, 'sistema', manager).catch((err) => console.error('[Agenda] Lembrete:', err.message));
            }
        }
    }
};

module.exports = schedulingService;
