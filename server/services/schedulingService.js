const { randomUUID } = require('crypto');
const { publish } = require('./events');
const { localDate, localTime, WEEKDAYS } = require('../utils/dates');
const db = require('../db/database');

const schedulingService = {
    // --- Availability Rules ---
    setAvailability: async (sessionId, rules) => {
        // rules: [{ dayOfWeek: 1, startTime: '09:00', endTime: '18:00' }]

        // Clear existing rules for this session
        await db.run('DELETE FROM scheduling_availability WHERE session_id = ?', [sessionId]);

        for (const rule of rules) {
            await db.run(
                'INSERT INTO scheduling_availability (id, session_id, day_of_week, start_time, end_time, is_active) VALUES (?, ?, ?, ?, ?, ?)',
                [
                    randomUUID(),
                    sessionId,
                    rule.day_of_week,
                    rule.start_time,
                    rule.end_time,
                    rule.is_active !== undefined ? rule.is_active : 1
                ]
            );
        }
        return { success: true };
    },

    getAvailability: async (sessionId) => {
        return await db.all('SELECT * FROM scheduling_availability WHERE session_id = ?', [sessionId]);
    },

    // --- Appointments ---
    // Aceita camelCase (IA) e snake_case (tela da agenda).
    createAppointment: async (data) => {
        const sessionId = data.sessionId || data.session_id;
        const startTime = Number(data.startTime ?? data.start_time);
        const endTime = Number(data.endTime ?? data.end_time) || startTime + 60 * 60000;
        if (!sessionId || !(startTime > 0) || endTime <= startTime) throw new Error('Data ou horário inválido.');

        const appointment = {
            id: `appt_${randomUUID()}`,
            session_id: sessionId,
            chat_id: data.chatId || data.chat_id || 'manual',
            customer_name: data.customerName || data.customer_name || null,
            customer_phone: data.customerPhone || data.customer_phone || null,
            customer_cpf: data.customerCpf || data.customer_cpf || null,
            address: data.address || null,
            service_name: data.serviceName || data.service_name || 'Consulta',
            start_time: startTime,
            end_time: endTime,
            status: 'confirmed',
            notes: data.notes || '',
            created_at: Date.now()
        };
        const columns = Object.keys(appointment);
        // Verificação e gravação no mesmo comando: dois clientes não levam o mesmo horário.
        const { changes } = await db.run(
            `INSERT INTO scheduling_appointments (${columns.join(', ')})
             SELECT ${columns.map(() => '?').join(', ')}
             WHERE NOT EXISTS (
                SELECT 1 FROM scheduling_appointments
                WHERE session_id = ? AND status != 'cancelled' AND start_time < ? AND end_time > ?)`,
            [...Object.values(appointment), sessionId, endTime, startTime]
        );
        if (!changes) throw Object.assign(new Error('Horário Indisponível'), { code: 'CONFLICT', status: 409 });
        publish('appointment_created', sessionId, appointment.chat_id, { appointmentId: appointment.id, service: appointment.service_name, start: startTime });
        return appointment;
    },

    getAppointments: async (sessionId, startDate, endDate) => {
        return await db.all(
            `SELECT * FROM scheduling_appointments 
             WHERE session_id = ? 
             AND start_time >= ? 
             AND start_time <= ?
             ORDER BY start_time ASC`,
            [sessionId, startDate, endDate]
        );
    },

    cancelAppointment: async (id) => {
        await db.run("UPDATE scheduling_appointments SET status = 'cancelled' WHERE id = ?", [id]);
        return { success: true };
    },

    deleteAppointment: async (id) => {
        await db.run("DELETE FROM scheduling_appointments WHERE id = ?", [id]);
        return { success: true };
    },

    updateAppointment: async (id, data) => {
        const allowed = ['customer_name', 'customer_phone', 'customer_cpf', 'address', 'service_name', 'start_time', 'end_time', 'notes', 'status'];
        const fields = allowed.filter((f) => data[f] !== undefined);
        if (fields.length) {
            await db.run(`UPDATE scheduling_appointments SET ${fields.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`, [
                ...fields.map((f) => data[f]),
                id
            ]);
        }
        return db.get('SELECT * FROM scheduling_appointments WHERE id = ?', [id]);
    },

    // --- Slot Calculation ---
    getAvailableSlots: async (sessionId, dateVal, durationMinutes = 60) => {
        // dateVal: 'YYYY-MM-DD'
        // Sem o horário, 'YYYY-MM-DD' é lido como UTC e cai no dia anterior no Brasil.
        const day = `${dateVal}T00:00:00`;
        const dateObj = new Date(day);
        const dayOfWeek = dateObj.getDay(); // 0-6

        // 1. Get working hours for this day
        const rule = await db.get(
            'SELECT * FROM scheduling_availability WHERE session_id = ? AND day_of_week = ? AND is_active = 1',
            [sessionId, dayOfWeek]
        );

        if (!rule) return []; // Closed today

        // 2. Get existing appointments for this day
        const startOfDay = new Date(day).setHours(0, 0, 0, 0);
        const endOfDay = new Date(day).setHours(23, 59, 59, 999);

        const appointments = await db.all(
            `SELECT start_time, end_time FROM scheduling_appointments 
             WHERE session_id = ? 
             AND status != 'cancelled'
             AND start_time >= ? AND end_time <= ?`,
            [sessionId, startOfDay, endOfDay]
        );

        // 3. Generate slots
        const slots = [];
        const [startHour, startMin] = rule.start_time.split(':').map(Number);
        const [endHour, endMin] = rule.end_time.split(':').map(Number);

        let currentSlot = new Date(day);
        currentSlot.setHours(startHour, startMin, 0, 0);

        const endTimeObj = new Date(day);
        endTimeObj.setHours(endHour, endMin, 0, 0);

        while (currentSlot.getTime() + durationMinutes * 60000 <= endTimeObj.getTime()) {
            const slotStart = currentSlot.getTime();
            const slotEnd = slotStart + durationMinutes * 60000;

            // Check collision
            const isBusy = appointments.some(app => {
                return (app.start_time < slotEnd && app.end_time > slotStart);
            });

            if (!isBusy && slotStart > Date.now()) {
                slots.push({
                    start: new Date(slotStart).toISOString(),
                    end: new Date(slotEnd).toISOString()
                });
            }

            // Move to next slot (interval = duration for now)
            currentSlot = new Date(slotEnd);
        }

        return slots;
    },

    /** Horários livres dos próximos dias, em texto, para a IA não oferecer horário ocupado. */
    describeNextSlots: async (sessionId, days = 7) => {
        const lines = [];
        for (let i = 0; i < days; i++) {
            const date = new Date();
            date.setDate(date.getDate() + i);
            const slots = await schedulingService.getAvailableSlots(sessionId, localDate(date));
            if (slots.length) {
                lines.push(`${WEEKDAYS[date.getDay()]} ${localDate(date)}: ${slots.map((s) => localTime(new Date(s.start))).join(', ')}`);
            }
        }
        return lines.join('\n') || 'Nenhum horário livre nos próximos dias.';
    }
};

module.exports = schedulingService;
