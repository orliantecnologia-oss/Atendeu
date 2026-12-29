const crmService = require('./crmService');
const db = require('../db/database');

class StatsService {
    async getDashboardStats(sessionId, range = '30d') {
        try {
            // Determine date filter
            let days = 30;
            if (range === '7d') days = 7;
            if (range === '90d') days = 90;

            const startDate = new Date();
            startDate.setDate(startDate.getDate() - days);
            startDate.setHours(0, 0, 0, 0);
            const startTimestamp = startDate.getTime();

            // 1. Leads e Funil (Filtrados por data de criação ou geral? Geralmente funil é o estado ATUAL, mas kpis de "novos" podem ser por período)
            // Vamos pegar TODOS os leads para o status atual do funil (snapshot), mas KPIs de entrada podem ser filtrados.
            // Para simplificar e bater com a UI, vamos pegar o acumulado para o Funil e KPIs de totais para o período.

            const allLeads = await crmService.getLeads(sessionId);
            const sessionLeads = Array.isArray(allLeads) ? allLeads : [];

            // Leads criados no período
            const newLeadsInPeriod = sessionLeads.filter(l => l.created_at >= startTimestamp);

            // As colunas padrão têm id "new_<sessão>"; comparar só com "new" zerava o funil.
            const inStage = (stage) => sessionLeads.filter((l) => l.status === stage || l.status === `${stage}_${sessionId}`).length;
            const funnel = {
                new: inStage('new'),
                interested: inStage('interested'),
                negotiation: inStage('negotiation'),
                closed: inStage('closed')
            };

            // 2. Mensagens (Total no período)
            const countRow = await db.get(
                `SELECT COUNT(*) as total FROM messages 
                 WHERE timestamp >= ? AND session_id = ?`,
                [startTimestamp, sessionId]
            );
            const totalMessages = countRow ? countRow.total : 0;

            // 3. Pedidos (Total e Receita no período)
            const ordersRow = await db.get(
                `SELECT COUNT(*) as total, SUM(total) as revenue FROM catalog_orders 
                 WHERE created_at >= ? AND session_id = ? AND status != 'cancelled'`,
                [startTimestamp, sessionId]
            );
            const totalOrders = ordersRow ? ordersRow.total : 0;
            const revenue = ordersRow ? (ordersRow.revenue || 0) : 0;

            const pendingRow = await db.get(
                "SELECT COUNT(*) as total FROM catalog_orders WHERE session_id = ? AND status IN ('pending', 'confirmed', 'preparing') AND total > 0",
                [sessionId]
            );
            const deliveryRow = await db.get(
                `SELECT ROUND(AVG(updated_at - created_at) / 60000.0) as minutes FROM catalog_orders
                 WHERE session_id = ? AND status = 'delivered' AND created_at >= ?`,
                [sessionId, startTimestamp]
            );
            // Tempo entre a mensagem do cliente e a resposta seguinte.
            const responseRow = await db.get(
                `SELECT ROUND(AVG(timestamp - previous) / 60000.0, 1) as minutes FROM (
                    SELECT role, timestamp,
                        LAG(timestamp) OVER w as previous, LAG(role) OVER w as previous_role
                    FROM messages WHERE session_id = ? AND timestamp >= ? AND source IS NULL
                    WINDOW w AS (PARTITION BY chat_id ORDER BY timestamp, id)
                 ) WHERE role = 'assistant' AND previous_role = 'user'`,
                [sessionId, startTimestamp]
            );

            // Mesma duração, imediatamente antes: base da variação mostrada nos relatórios.
            const before = startTimestamp - (Date.now() - startTimestamp);
            const previous = await db.get(
                `SELECT (SELECT COUNT(*) FROM leads WHERE session_id = ? AND created_at >= ? AND created_at < ?) AS totalLeads,
                    (SELECT COUNT(*) FROM messages WHERE session_id = ? AND timestamp >= ? AND timestamp < ?) AS totalMessages,
                    (SELECT COUNT(*) FROM catalog_orders WHERE session_id = ? AND created_at >= ? AND created_at < ? AND status != 'cancelled') AS totalOrders,
                    (SELECT COALESCE(SUM(total), 0) FROM catalog_orders WHERE session_id = ? AND created_at >= ? AND created_at < ? AND status != 'cancelled') AS revenue`,
                Array(4).fill([sessionId, before, startTimestamp]).flat()
            );

            // 4. Conversões (Leads que viraram 'closed' E pedidos feitos? Vamos usar 'closed' status como conversão base)
            // Taxa = Closed / Total Leads Ativos (ou Total Criados no periodo? Vamos usar Total da Base para simplificar a visão geral)
            const totalLeadsCount = sessionLeads.length || 1; // avoid division by zero
            const conversionRate = ((funnel.closed / totalLeadsCount) * 100).toFixed(1);

            // 5. Atividade Diária (Gráfico)
            // Agrupar por Dia (dd/mm)
            const dailyData = await db.all(
                `SELECT 
                    strftime('%d/%m', datetime(timestamp/1000, 'unixepoch', 'localtime')) as date,
                    COUNT(*) as messages
                 FROM messages 
                 WHERE timestamp >= ? 
                 AND session_id = ?
                 GROUP BY date
                 ORDER BY timestamp ASC`,
                [startTimestamp, sessionId]
            );

            // Buscar leads criados por dia
            // Como leads estão em memória (array), vamos agrupar no código
            const leadsByDay = {};
            newLeadsInPeriod.forEach(l => {
                const d = new Date(l.created_at || Date.now());
                const key = `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1).toString().padStart(2, '0')}`;
                leadsByDay[key] = (leadsByDay[key] || 0) + 1;
            });

            // Buscar pedidos por dia
            const ordersByDayData = await db.all(
                `SELECT 
                    strftime('%d/%m', datetime(created_at/1000, 'unixepoch', 'localtime')) as date,
                    COUNT(*) as count
                 FROM catalog_orders 
                 WHERE created_at >= ? AND session_id = ?
                 GROUP BY date`,
                [startTimestamp, sessionId]
            );
            const ordersByDay = {};
            ordersByDayData.forEach(r => ordersByDay[r.date] = r.count);

            // Merge Data para o gráfico flui (preencher dias faltantes seria ideal, mas vamos retornar o que tem por enquanto)
            // Para preencher dias vazios:
            const activityChart = [];
            for (let d = 0; d < days; d++) {
                const dateObj = new Date();
                dateObj.setDate(dateObj.getDate() - (days - 1 - d));
                const key = `${dateObj.getDate().toString().padStart(2, '0')}/${(dateObj.getMonth() + 1).toString().padStart(2, '0')}`;

                // Encontrar dados para este dia
                const msgVal = dailyData.find(x => x.date === key)?.messages || 0;
                const leadVal = leadsByDay[key] || 0;
                const orderVal = ordersByDay[key] || 0;

                activityChart.push({
                    date: key,
                    leads: leadVal,
                    messages: msgVal,
                    orders: orderVal
                });
            }

            // 6. Top Channels (Origem)
            // Baseado em tags ou algum campo de origem? Vamos usar tags por enquanto se houver, ou random placeholder se não tiver dados reais.
            // O código original usava mock. Vamos tentar inferir "origem" de tags como "instagram", "facebook", "google".
            const channelCounts = { 'WhatsApp': 0, 'Instagram': 0, 'Site': 0, 'Indicação': 0, 'Outros': 0 };
            sessionLeads.forEach(l => {
                const tags = (l.tags || []).map(t => t.toLowerCase());
                if (tags.some(t => t.includes('insta'))) channelCounts['Instagram']++;
                else if (tags.some(t => t.includes('site') || t.includes('web'))) channelCounts['Site']++;
                else if (tags.some(t => t.includes('indica'))) channelCounts['Indicação']++;
                else channelCounts['WhatsApp']++; // Default
            });

            const topChannels = Object.entries(channelCounts)
                .map(([name, value]) => ({ name, value }))
                .filter(x => x.value > 0)
                .map(x => ({ ...x, value: Math.round((x.value / totalLeadsCount) * 100) }))
                .sort((a, b) => b.value - a.value)
                .slice(0, 4);

            if (topChannels.length === 0) topChannels.push({ name: 'Direto', value: 100 });

            // Mapear funil para formato do gráfico
            const funnelBreakdown = [
                { name: 'Novos', value: funnel.new },
                { name: 'Interessados', value: funnel.interested },
                { name: 'Negociação', value: funnel.negotiation },
                { name: 'Convertidos', value: funnel.closed }
            ];

            // 7. Preparar dados para Dashboard.tsx (Legacy) e ReportingDashboard.tsx (New)
            const today = new Date();
            const todayKey = `${today.getDate().toString().padStart(2, '0')}/${(today.getMonth() + 1).toString().padStart(2, '0')}`;

            return {
                // Estrutura para Dashboard.tsx
                kpis: {
                    totalLeads: newLeadsInPeriod.length,
                    activeNegotiations: funnel.negotiation,
                    salesClosed: funnel.closed,
                    totalMessagesEstimate: totalMessages
                },
                funnel: funnel,
                activityChart: activityChart.map(d => ({ name: d.date, msgs: d.messages })),
                orders: {
                    today: ordersByDay[todayKey] || 0,
                    pending: pendingRow.total,
                    revenue: revenue,
                    avgDeliveryTime: deliveryRow.minutes || 0
                },

                // Estrutura para ReportingDashboard.tsx e dados compartilhados
                totalLeads: newLeadsInPeriod.length,
                conversions: funnel.closed,
                conversionRate: parseFloat(conversionRate),
                totalMessages: totalMessages,
                avgResponseTime: responseRow.minutes || 0,
                totalOrders: totalOrders,
                revenue: revenue,
                activeChats: sessionLeads.length,
                topChannels,
                dailyActivity: activityChart,
                funnelBreakdown,
                previous
            };

        } catch (error) {
            console.error('[Stats] Erro ao calcular stats reais:', error);
            // Return empty structure with ALL fields to prevent crashes
            return {
                kpis: {
                    totalLeads: 0,
                    activeNegotiations: 0,
                    salesClosed: 0,
                    totalMessagesEstimate: 0
                },
                funnel: { new: 0, interested: 0, negotiation: 0, closed: 0 },
                activityChart: [],
                orders: { today: 0, pending: 0, revenue: 0, avgDeliveryTime: 0 },

                totalLeads: 0,
                conversions: 0,
                conversionRate: 0,
                totalMessages: 0,
                avgResponseTime: 0,
                totalOrders: 0,
                revenue: 0,
                activeChats: 0,
                topChannels: [],
                dailyActivity: [],
                funnelBreakdown: [],
                previous: null
            };
        }
    }
}

module.exports = new StatsService();
