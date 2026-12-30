/** Tudo que o dono pode fazer pelo painel. Cada operação confere o que recebeu e devolve, no máximo, um resultado. */
const QRCode = require('qrcode');
const db = require('../../db/database');
const files = require('../agent/files');
const queue = require('../agent/queue');
const campaignService = require('../campaignService');
const catalogService = require('../catalogService');
const chatService = require('../chatService');
const crmService = require('../crmService');
const automationService = require('../automationService');
const followupService = require('../followupService');
const knowledgeBase = require('../knowledgeBase');
const learningService = require('../learningService');
const linkService = require('../linkService');
const mediaStore = require('../mediaStore');
const notesService = require('../notesService');
const notificationService = require('../notificationService');
const ownerService = require('../ownerService');
const privacyService = require('../privacyService');
const quickReplyService = require('../quickReplyService');
const radarService = require('../radarService');
const reportService = require('../reportService');
const schedulingService = require('../schedulingService');
const scheduledService = require('../scheduledService');
const setupService = require('../setupService');
const backupService = require('../backupService');
const handler = require('../baileys/messageHandler');
const { settings, search } = require('./views');
const { parsePhone, parsePhones, samePhone } = require('../../utils/phone');
const pulse = require('../../utils/pulse');

const HOUR = 3600000;
const MAX_IMPORT = 1000;
const TEMPERATURES = ['cold', 'warm', 'hot'];
const fail = (status, message) => Object.assign(new Error(message), { status });
const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const listOf = (value) => (Array.isArray(value) ? value : [value]).filter(Boolean).map(String).slice(0, 2000);

/** Aceita "1.500,00", 1500 e vazio, que apaga o valor. */
function money(raw) {
    if (raw === null || raw === '') return null;
    const value = typeof raw === 'number' ? raw : Number(String(raw).replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.'));
    if (!(value >= 0) || value >= 1e9) throw fail(400, 'Escreva um valor em reais, como 1500 ou 1.500,00.');
    return Math.round(value * 100) / 100;
}

function createOperations(bridge) {
    const { manager } = bridge;
    const id = () => bridge.main().config.id;
    const save = (changes) => manager.updateSessionConfig(id(), changes);
    const lead = async (chat) => {
        const found = chat && (await crmService.getLead(id(), String(chat)));
        if (!found) throw fail(404, 'Este contato não existe mais.');
        return found;
    };
    const today = () => new Date().toLocaleDateString('sv-SE');

    /** O dono escreveu: o Muse sai desta conversa por um tempo, como quando ele responde pelo celular. */
    const takeOver = (chat) => crmService.setBotPaused(id(), chat, true, { until: handler.manualPause(bridge.main().config) });

    const own = {
        estado() {},

        // --- WHATSAPP ---
        async conectar() {
            const { connection } = bridge.main();
            if (!connection.isConnected && !connection.isBusy) await connection.wake();
        },
        async codigo({ numero }) {
            const phone = parsePhone(numero);
            if (!phone) throw fail(400, 'Escreva o número do WhatsApp com DDD.');
            await bridge.main().connection.pair(phone);
        },
        cancelar() {
            const { connection } = bridge.main();
            if (!connection.isConnected) connection.stop();
        },
        async desconectar() {
            await bridge.main().connection.logout();
        },

        // --- MUSE ---
        async ativo({ valor, ate }) {
            await save(ate ? { active: true, pausedUntil: Number(ate) } : { active: !!valor });
            if (valor && !ate) await bridge.recover(); // quem escreveu enquanto o Muse estava fora ainda espera
        },
        async configurar(changes) {
            const allowed = new Set(Object.keys(settings({})));
            const clean = Object.fromEntries(Object.entries(changes || {}).filter(([key]) => allowed.has(key)));
            if (clean.summary) clean.summary = { ...clean.summary, last: bridge.main().config.summary?.last };
            await save(clean);
            if (clean.audience || clean.authorized) await bridge.recover();
        },
        async autorizar({ numeros }) {
            const { config } = bridge.main();
            const phones = parsePhones(numeros);
            if (!phones.length) throw fail(400, 'Escreva ao menos um número com DDD.');
            await save({ authorized: [...(config.authorized || []), ...phones], blocked: (config.blocked || []).filter((b) => !phones.some((p) => samePhone(p, b))) });
            await bridge.recover();
        },
        async desautorizar({ numero }) {
            const phone = parsePhone(numero);
            await save({ authorized: (bridge.main().config.authorized || []).filter((p) => !phone || !samePhone(p, phone)) });
        },
        async bloquear({ numeros }) {
            const { config } = bridge.main();
            const phones = parsePhones(numeros);
            if (!phones.length) throw fail(400, 'Escreva ao menos um número com DDD.');
            await save({ blocked: [...(config.blocked || []), ...phones], authorized: (config.authorized || []).filter((a) => !phones.some((p) => samePhone(p, a))) });
        },
        async desbloquear({ numero }) {
            const phone = parsePhone(numero);
            await save({ blocked: (bridge.main().config.blocked || []).filter((p) => !phone || !samePhone(p, phone)) });
        },
        comecar: (args) => setupService.applyTemplate(manager, id(), args),
        concluirInicio: () => save({ setupDone: true }),
        amostra({ nome }) {
            const voice = (bridge.main().config.voices || []).find((v) => v.name === nome);
            if (!voice?.sample) throw fail(404, 'Esta voz não tem amostra.');
            return { audio: files.sampleUrl(voice.sample) };
        },
        async ensinar({ id: gap, pergunta, resposta }) {
            await learningService.answer(id(), gap || null, { question: pergunta, answer: resposta });
        },
        esquecer: ({ id: gap }) => learningService.dismiss(id(), String(gap)),
        testar: ({ texto }) => bridge.simulate(texto),
        limparTeste: () => bridge.clearSimulation(),

        // --- ARQUIVOS ---
        async arquivo(args) {
            const knowledge = args.destino === 'conhecimento';
            if (knowledge && !/\.(pdf|txt|csv|md|json)$/i.test(args.nome || '')) throw fail(400, 'Para o Muse ler, envie PDF, TXT, CSV ou MD.');
            const name = files.receive({ ...args, nome: String(args.nome || '').replace(/\.(md|json)$/i, '.txt') });
            if (!name) return {};
            if (!knowledge) return { arquivoEnviado: name };
            const fs = require('fs');
            const file = files.check(name).file;
            try {
                await knowledgeBase.addDocument(id(), { name: args.nome, buffer: fs.readFileSync(file) });
            } finally {
                fs.rmSync(file, { force: true });
            }
            pulse.bump();
            return { arquivoEnviado: args.nome };
        },
        conhecimentoExcluir({ nome }) {
            knowledgeBase.deleteDocument(id(), nome);
            pulse.bump();
        },
        bibliotecaExcluir({ nome }) {
            files.removeFromLibrary(nome);
            pulse.bump();
        },
        async midia({ id: message, parte }) {
            const found = await db.get('SELECT media FROM messages WHERE id = ? AND session_id = ?', [Number(message), id()]);
            const piece = found?.media && mediaStore.read(found.media, parte);
            if (!piece) throw fail(404, 'Este arquivo já foi apagado. Os arquivos ficam guardados por 30 dias.');
            return piece;
        },

        // --- PRODUTOS E RESPOSTAS RÁPIDAS ---
        async produtoSalvar({ id: product, nome, descricao, preco, categoria, disponivel }) {
            const data = { name: nome, description: descricao, price: preco, category: categoria, available: disponivel };
            if (product) await catalogService.updateProduct(id(), String(product), data);
            else {
                await catalogService.addProduct(id(), data);
                if (!bridge.main().config.catalogEnabled) await save({ catalogEnabled: true });
            }
        },
        produtoExcluir: ({ id: product }) => catalogService.deleteProduct(id(), String(product)),
        async produtosImportar({ produtos }) {
            if (!Array.isArray(produtos) || produtos.length > MAX_IMPORT) throw fail(400, `Mande até ${MAX_IMPORT} produtos por vez.`);
            const current = await catalogService.getProducts(id());
            let imported = 0;
            for (const p of produtos) {
                const data = { name: p?.nome, description: p?.descricao || '', price: p?.preco, category: p?.categoria || '' };
                const twin = current.find((c) => c.name.toLowerCase() === clip(p?.nome, 120).toLowerCase());
                try {
                    if (twin) await catalogService.updateProduct(id(), twin.id, data);
                    else await catalogService.addProduct(id(), data);
                    imported++;
                } catch (err) {
                    if (err.status !== 400) throw err; // linha sem nome ou sem preço: fica de fora
                }
            }
            if (imported) await save({ catalogEnabled: true });
            return { importados: imported, ignorados: produtos.length - imported };
        },
        rapidaSalvar: ({ id: reply, titulo, texto }) => quickReplyService.save(id(), reply, { title: titulo, content: texto }).then(() => {}),
        rapidaExcluir: ({ id: reply }) => quickReplyService.remove(id(), reply),
        rapidaUsada: ({ id: reply }) => quickReplyService.used(id(), reply),

        // --- CONVERSAS ---
        async enviar({ chat, texto }) {
            const text = String(texto || '').trim().slice(0, 6000);
            if (!text) throw fail(400, 'Escreva a mensagem.');
            const { chat_id: chatId } = await lead(chat);
            await chatService.sendText(id(), chatId, text, 'dono', manager);
            await takeOver(chatId);
        },
        async enviarArquivo({ chat, arquivo, texto, voz }) {
            const { chat_id: chatId } = await lead(chat);
            const [item] = await files.collect([{ file: arquivo, voice: !!voz }]);
            const caption = files.canCaption(item) ? String(texto || '').trim().slice(0, 1000) : '';
            await chatService.sendFile(id(), chatId, item, caption, 'dono', manager);
            await takeOver(chatId);
        },
        aprovar: ({ ref, texto }) => bridge.approve(ref, texto),
        ignorar: ({ ref }) => bridge.ignore(ref),
        async pausar({ chat, valor, horas }) {
            const { chat_id: chatId } = await lead(chat);
            await crmService.setBotPaused(id(), chatId, !!valor, { until: Number(horas) > 0 ? Date.now() + Math.min(Number(horas), 720) * HOUR : null });
        },
        /** Está tudo certo com esta conversa: sai da lista de quem precisa do dono e volta para o Muse. */
        async resolver({ chat }) {
            const { chat_id: chatId } = await lead(chat);
            await crmService.setBotPaused(id(), chatId, false);
            await queue.close(id(), chatId);
            await radarService.dismiss(id(), chatId);
        },
        async lida({ chat, valor }) {
            const { id: leadId } = await lead(chat);
            await db.run('UPDATE leads SET seen_at = ? WHERE id = ?', [valor === false ? 0 : Date.now(), leadId]);
        },
        async nota({ chat, texto }) {
            const { chat_id: chatId } = await lead(chat);
            await notesService.add(id(), chatId, texto);
        },
        notaExcluir: ({ chat, id: note }) => notesService.remove(id(), String(chat), String(note)),
        async tarefa({ chat, titulo, para }) {
            const title = clip(titulo, 200);
            if (!title) throw fail(400, 'Escreva o que lembrar.');
            if (!(Number(para) > 0)) throw fail(400, 'Escolha o dia do lembrete.');
            await notificationService.addTask(id(), chat ? (await lead(chat)).chat_id : null, title, Number(para));
        },
        tarefaConcluir: ({ id: task }) => notificationService.completeTask(id(), String(task)),
        async agendarMensagem({ chat, tipo, texto, para }) {
            const { chat_id: chatId } = await lead(chat);
            await scheduledService.create(id(), chatId, { kind: tipo, content: texto, runAt: para });
        },
        agendadaCancelar: ({ id: message }) => scheduledService.cancel(id(), String(message)),
        /** O Muse escreve o que o dono pediu e devolve como rascunho. */
        async pedir({ chat, texto }) {
            const { chat_id: chatId } = await lead(chat);
            const task = String(texto || '').trim().slice(0, 1500);
            if (!task) throw fail(400, 'Diga ao Muse o que escrever.');
            await queue.openTask(id(), chatId, task);
        },

        // --- PEDIDOS AO MUSE ---
        montar: ({ texto }) => setupService.request(id(), 'montar', texto).then(() => {}),
        analisar: ({ texto }) => setupService.request(id(), 'analisar', texto).then(() => {}),
        pedidoCancelar: ({ id: request }) => setupService.cancel(id(), Number(request)),
        propostaAplicar: ({ id: request, escolhas }) => setupService.applyProposal(manager, id(), request, escolhas),

        // --- CONTATOS ---
        async contatoSalvar({ chat, nome, email, valor, resumo, interesse }) {
            const { chat_id: chatId } = await lead(chat);
            if (email && !/^\S+@\S+\.\S+$/.test(email)) throw fail(400, 'Este e-mail não parece completo.');
            await crmService.updateLead(id(), chatId, {
                name: nome === undefined ? undefined : clip(nome, 80) || chatId.split('@')[0],
                email: email === undefined ? undefined : clip(email, 120),
                value: valor === undefined ? undefined : money(valor),
                summary: resumo === undefined ? undefined : String(resumo).trim().slice(0, 1000),
                temperature: TEMPERATURES.includes(interesse) ? interesse : undefined
            });
        },
        async contatoNovo({ telefone, nome, etiqueta }) {
            const phone = parsePhone(telefone);
            if (!phone) throw fail(400, 'Escreva o número com DDD.');
            const rows = await db.all("SELECT chat_id FROM leads WHERE session_id = ? AND chat_id LIKE '%@s.whatsapp.net'", [id()]);
            const twin = rows.find((r) => samePhone(r.chat_id.split('@')[0], phone))?.chat_id;
            const chatId = twin || (await chatService.openChat(id(), phone, manager, clip(nome, 80)));
            if (twin && clip(nome, 80)) await crmService.updateLead(id(), chatId, { name: clip(nome, 80) });
            if (etiqueta) await crmService.addTag(id(), chatId, etiqueta);
            // Quem o dono cadastra aparece nas conversas, pronto para a primeira mensagem.
            await db.run("UPDATE leads SET last_message_from = COALESCE(last_message_from, 'bot') WHERE session_id = ? AND chat_id = ?", [id(), chatId]);
            return { chat: chatId };
        },
        /** Da planilha para os contatos. Não envia nada nem confere se o número tem WhatsApp. */
        async contatosImportar({ contatos, etiqueta }) {
            if (!Array.isArray(contatos) || contatos.length > MAX_IMPORT) throw fail(400, `Mande até ${MAX_IMPORT} contatos por vez.`);
            const rows = await db.all("SELECT chat_id FROM leads WHERE session_id = ? AND chat_id LIKE '%@s.whatsapp.net'", [id()]);
            const known = new Map(rows.map((r) => [canonical(r.chat_id.split('@')[0]), r.chat_id]));
            const out = { novos: 0, atualizados: 0, ignorados: 0 };
            for (const c of contatos) {
                const phone = campaignService.readPhone(c?.telefone);
                if (!phone) {
                    out.ignorados++;
                    continue;
                }
                let chatId = known.get(canonical(phone));
                if (chatId) out.atualizados++;
                else {
                    chatId = `${phone}@s.whatsapp.net`;
                    await crmService.ensureContact(id(), chatId, clip(c.nome, 80));
                    known.set(canonical(phone), chatId);
                    out.novos++;
                }
                const email = /^\S+@\S+\.\S+$/.test(c.email || '') ? clip(c.email, 120) : undefined;
                if (clip(c.nome, 80) || email) await crmService.updateLead(id(), chatId, { name: clip(c.nome, 80) || undefined, email });
                if (etiqueta) await crmService.changeTags(id(), chatId, (tags) => (tags.includes(clip(etiqueta, 40)) ? tags : [...tags, clip(etiqueta, 40)]));
            }
            return out;
        },
        async contatosAcao({ chats, acao, valor }) {
            const actions = {
                etiquetar: (chat) => crmService.addTag(id(), chat, valor),
                desetiquetar: (chat) => crmService.removeTag(id(), chat, valor),
                etapa: (chat) => own.etapa({ chat, etapa: valor }),
                pausar: (chat) => crmService.setBotPaused(id(), chat, true),
                retomar: (chat) => crmService.setBotPaused(id(), chat, false)
            };
            if (!Object.hasOwn(actions, String(acao))) throw fail(400, 'Ação desconhecida.');
            for (const chat of listOf(chats)) await actions[acao](chat);
        },
        /** Uma planilha com os contatos, nas colunas que a importação e os disparos entendem. */
        async contatosExportar({ etiqueta, etapa }) {
            const stages = await crmService.getColumns(id());
            const where = ['session_id = ?', "chat_id LIKE '%@s.whatsapp.net'"];
            const params = [id()];
            if (etiqueta) where.push('EXISTS (SELECT 1 FROM json_each(leads.tags) WHERE value = ?)') && params.push(String(etiqueta));
            if (etapa) where.push('status = ?') && params.push(String(etapa));
            const rows = await db.all(`SELECT * FROM leads WHERE ${where.join(' AND ')} ORDER BY name LIMIT 20000`, params);
            // Célula que começa com = + - @ seria lida como fórmula pelo Excel.
            const cell = (value) => {
                const text = String(value ?? '');
                const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
                return /[;"\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
            };
            const lines = rows.map((l) =>
                [l.name, l.chat_id.split('@')[0], l.email, stages.find((s) => s.id === l.status)?.title || '', JSON.parse(l.tags || '[]').join(', '), l.value ?? '', new Date(l.last_update).toLocaleDateString('pt-BR')].map(cell).join(';')
            );
            return { nome: `contatos-${today()}.csv`, conteudo: ['Nome;Telefone;E-mail;Etapa;Etiquetas;Valor;Última conversa', ...lines].join('\r\n') };
        },
        async contatoDados({ chat }) {
            const data = await privacyService.exportContact(id(), (await lead(chat)).chat_id);
            return { nome: `contato-${data.contato.telefone}.json`, conteudo: JSON.stringify(data, null, 2) };
        },
        async contatoApagar({ chat }) {
            await privacyService.eraseContact(id(), (await lead(chat)).chat_id);
        },
        async contatoSaida({ chat, valor }) {
            await crmService.setOptOut(id(), (await lead(chat)).chat_id, !!valor);
        },
        async etiqueta({ chat, etiqueta, remover }) {
            const { chat_id: chatId } = await lead(chat);
            if (remover) await crmService.removeTag(id(), chatId, etiqueta);
            else await crmService.addTag(id(), chatId, etiqueta);
        },
        async etiquetaSalvar({ nome, novo, cor }) {
            const { config } = bridge.main();
            const next = clip(novo, 40) || nome;
            if (next !== nome) await crmService.renameTag(id(), nome, next);
            const { [nome]: old, ...colors } = config.tagColors || {};
            await save({ tagColors: { ...colors, [next]: cor ?? old ?? 0 } });
        },
        async etiquetaExcluir({ nome }) {
            await crmService.renameTag(id(), String(nome), null);
            const { [nome]: _, ...colors } = bridge.main().config.tagColors || {};
            await save({ tagColors: colors });
        },
        async etapa({ chat, etapa }) {
            const { chat_id: chatId } = await lead(chat);
            if (!(await crmService.getColumns(id())).some((c) => c.id === etapa)) throw fail(400, 'Esta etapa não existe mais.');
            await crmService.updateLeadStatus(id(), chatId, etapa);
        },
        etapas: ({ lista }) => crmService.saveColumns(id(), (Array.isArray(lista) ? lista : []).map((s) => ({ id: s?.id, title: s?.nome, kind: s?.tipo }))),

        // --- AGENDA ---
        async compromissoSalvar({ id: appointment, chat, nome, telefone, servico, inicio, duracao, notas, endereco }) {
            const start = Number(inicio);
            const minutes = Math.min(Math.max(Number(duracao) || 60, 5), 1440);
            const data = { customer_name: clip(nome, 80), customer_phone: clip(telefone, 30), service_name: clip(servico, 80) || 'Atendimento', start_time: start, end_time: start + minutes * 60000, notes: clip(notas, 500), address: clip(endereco, 200) };
            if (!data.customer_name) throw fail(400, 'Escreva o nome de quem vem.');
            if (appointment) await schedulingService.updateAppointment(id(), String(appointment), data);
            else {
                const phone = parsePhone(telefone);
                await schedulingService.createAppointment({ ...data, session_id: id(), chat_id: chat || (phone ? `${phone}@s.whatsapp.net` : 'manual') });
            }
        },
        compromissoSituacao: ({ id: appointment, situacao }) => schedulingService.updateAppointment(id(), String(appointment), { status: situacao }).then(() => {}),
        async expediente({ dias, duracao }) {
            await schedulingService.setAvailability(id(), (Array.isArray(dias) ? dias : []).map((d) => ({ day_of_week: d.dia, start_time: d.inicio, end_time: d.fim, is_active: d.aberto })));
            await save({ schedulingEnabled: true, ...(duracao ? { serviceMinutes: duracao } : {}) });
        },

        // --- AUTOMAÇÕES ---
        async regraSalvar({ regra }) {
            const { id: rule } = await automationService.save(id(), regra?.id || null, regra || {});
            return { id: rule };
        },
        regraLigar: ({ id: rule, valor }) => automationService.toggle(id(), String(rule), !!valor).then(() => {}),
        regraExcluir: ({ id: rule }) => automationService.remove(id(), String(rule)).then(() => {}),
        async sequenciaSalvar({ id: sequence, nome, gatilho, valor, mensagens }) {
            return {
                id: await followupService.saveSequence(id(), sequence || null, {
                    name: nome, trigger_type: gatilho, trigger_value: valor,
                    steps: (Array.isArray(mensagens) ? mensagens : []).map((m) => ({ message_content: m?.texto, delay_seconds: m?.espera, message_type: m?.tipo }))
                })
            };
        },
        sequenciaLigar: ({ id: sequence, valor }) => followupService.toggleSequence(id(), String(sequence), !!valor),
        sequenciaExcluir: ({ id: sequence }) => followupService.deleteSequence(id(), String(sequence)),
        async sequenciaInscrever({ chat, id: sequence }) {
            const found = await lead(chat);
            await followupService.enrollLead(id(), found.id, found.chat_id, String(sequence));
        },
        async sequenciaTirar({ chat, id: sequence }) {
            await followupService.unenroll(id(), (await lead(chat)).chat_id, String(sequence));
        },
        async linkSalvar({ id: link, nome, mensagem, etiqueta }) {
            return { id: await linkService.save(id(), link || null, { name: nome, message: mensagem, tag: etiqueta }) };
        },
        linkExcluir: ({ id: link }) => linkService.remove(id(), String(link)),
        /** O QR Code do link, para imprimir ou pôr no balcão. */
        async linkQr({ id: link }) {
            const found = (await linkService.list(id())).find((l) => l.id === String(link));
            const phone = bridge.main().connection.sock?.user?.id?.split(/[:@]/)[0];
            if (!found) throw fail(404, 'Este link não existe mais.');
            if (!phone) throw fail(409, 'Conecte o WhatsApp para gerar o QR Code.');
            const url = `https://wa.me/${phone}?text=${encodeURIComponent(found.message)}`;
            return { nome: url, conteudo: await QRCode.toDataURL(url, { width: 720, margin: 2 }) };
        },

        // --- SISTEMA ---
        avisoLido: ({ id: notice }) => (notice ? notificationService.markAsRead(id(), String(notice)) : notificationService.markAllAsRead(id())).then(() => {}),
        buscar: ({ texto }) => search(id(), texto),
        async copiaAgora() {
            const target = await backupService.run({ force: true });
            pulse.bump();
            return { arquivo: target };
        },
        async relatorioCsv({ dias }) {
            const days = [7, 30, 90].includes(Number(dias)) ? Number(dias) : 30;
            return { nome: `relatorio-${days}-dias-${today()}.csv`, conteudo: await reportService.csv(id(), days) };
        },
        async resumoAgora() {
            const { config, connection } = bridge.main();
            const sock = connection.isConnected && connection.getSocket();
            if (!sock) throw fail(503, 'O WhatsApp está desconectado.');
            await sock.sendMessage(handler.ownChat(sock), { text: await ownerService.summary(config) });
        },
        /** Leva a configuração para outra instalação. Sem conversas, contatos nem chaves. */
        async configuracaoExportar() {
            const { config } = bridge.main();
            const { efipay_pix_key: _p, webhookUrl: _w, webhookEnabled: _e, authorized: _a, blocked: _b, ...rest } = settings(config);
            const taught = (await learningService.list(id())).filter((g) => g.status === 'answered').map((g) => ({ pergunta: g.question, resposta: g.answer }));
            const data = {
                multbot: 5, config: rest, perguntas: taught,
                etapas: (await crmService.getColumns(id())).map((s) => ({ nome: s.title, tipo: s.kind })),
                rapidas: (await quickReplyService.list(id())).map((r) => ({ titulo: r.title, texto: r.content })),
                produtos: (await catalogService.getProducts(id())).map((p) => ({ nome: p.name, preco: p.price, descricao: p.description, categoria: p.category }))
            };
            return { nome: `multbot-configuracao-${today()}.json`, conteudo: JSON.stringify(data, null, 2) };
        },
        async configuracaoImportar({ dados }) {
            if (dados?.multbot !== 5 || typeof dados.config !== 'object') throw fail(400, 'Este arquivo não é uma configuração do MultBot 5.');
            const filled = Object.fromEntries(Object.entries(dados.config).filter(([, value]) => value !== null));
            await own.configurar(filled);
            const known = await learningService.list(id());
            for (const q of (dados.perguntas || []).slice(0, 500)) {
                if (q?.pergunta && q?.resposta) await learningService.answer(id(), known.find((k) => k.question === q.pergunta)?.id || null, { question: q.pergunta, answer: q.resposta });
            }
            const quick = await quickReplyService.list(id());
            for (const r of (dados.rapidas || []).slice(0, 200)) if (r?.titulo && r?.texto && !quick.some((x) => x.title === r.titulo)) await quickReplyService.save(id(), null, { title: r.titulo, content: r.texto });
            if (dados.produtos?.length) await own.produtosImportar({ produtos: dados.produtos.slice(0, MAX_IMPORT) });
            if (dados.etapas?.length && !(await db.get("SELECT 1 FROM leads WHERE session_id = ? AND status != 'archived' LIMIT 1", [id()]))) {
                const current = await crmService.getColumns(id());
                await crmService.saveColumns(id(), dados.etapas.map((s, i) => ({ id: current[i]?.id, title: s.nome, kind: s.tipo })));
            }
        }
    };

    const canonical = (digits) => digits.replace(/^(55\d{2})9(\d{8})$/, '$1$2');
    for (const [name, run] of Object.entries(campaignService.operations)) own[name] = (args) => run(id(), args, manager);
    return own;
}

module.exports = { createOperations };
