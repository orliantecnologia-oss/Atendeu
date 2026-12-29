const db = require('../server/db/database');
const notificationService = require('../server/services/notificationService');

async function testNotificationsAndTasks() {
    console.log('--- TESTANDO SISTEMA DE NOTIFICAÇÕES E TAREFAS ---');

    const sessionId = 'default';
    const chatId = '5511999999999@s.whatsapp.net';

    // 1. Testar criação de Task
    console.log('\n[Teste] Criando uma tarefa de exemplo...');
    const taskId = `task_test_${Date.now()}`;
    await db.run(
        'INSERT INTO tasks (id, session_id, chat_id, title, due_date, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [taskId, sessionId, chatId, 'Testar o sistema de lembretes', Date.now() + 86400000, 'pending', Date.now()]
    );

    const tasks = await notificationService.getTasks(sessionId);
    if (tasks.some(t => t.id === taskId)) {
        console.log('✅ Sucesso: Tarefa encontrada no banco de dados.');
    } else {
        console.error('❌ Erro: Tarefa não encontrada.');
    }

    // 2. Testar criação de Notificação
    console.log('\n[Teste] Criando notificações de tipos diferentes...');
    await notificationService.create(sessionId, 'order', 'Novo pedido #123 recebido');
    await notificationService.create(sessionId, 'appointment', 'Novo agendamento para amanhã');

    const unread = await notificationService.getUnread(sessionId);
    console.log(`✅ Sucesso: ${unread.length} notificações não lidas encontradas.`);

    if (unread.some(n => n.type === 'order') && unread.some(n => n.type === 'appointment')) {
        console.log('✅ Sucesso: Tipos de notificação (order/appointment) persistidos corretamente.');
    } else {
        console.error('❌ Erro: Falha na persistência dos tipos de notificação.');
    }

    console.log('\n--- TESTE CONCLUÍDO ---');
}

testNotificationsAndTasks().catch(console.error);
