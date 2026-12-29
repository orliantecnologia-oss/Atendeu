const catalogService = require('../catalogService');
const orderService = require('../orderService');
const notificationService = require('../notificationService');
const openRouter = require('../ai/openrouter');
const aiUsage = require('../aiUsage');

const normalize = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const SHOW_CATALOG = /\b(cardapio|menu|catalogo|fazer (um )?pedido|ver (os )?produtos|lista de (produtos|precos)|quais (os )?produtos|o que (voces? )?tem)\b/;
const SHOW_CART = /\b(meu (pedido|carrinho)|ver (o )?(carrinho|pedido)|o que eu pedi|resumo do pedido)\b/;
const CONFIRM = /^(sim,? )?(pode )?(confirmar?|confirmo|finalizar?|fechar)( (o )?pedido)?[.! ]*$/;
const CANCEL = /^(quero )?(cancelar?|desistir)( (o |meu )?pedido)?[.! ]*$/;

/** Atalhos do catálogo que não dependem da IA. Devolve true se a mensagem já foi respondida. */
async function handle({ chatId, userMessage, pushName, config, io, say }) {
    const msg = normalize(userMessage);
    const catalog = await catalogService.getFormattedCatalog(config.id);
    if (!catalog) return false;

    if (SHOW_CART.test(msg)) {
        const order = await orderService.getActiveOrder(config.id, chatId);
        await say(
            order?.items.length
                ? `${orderService.formatOrderSummary(order)}\n\nDeseja confirmar ou adicionar mais itens?`
                : 'Seu carrinho está vazio. Digite "menu" para ver nossos produtos!'
        );
        return true;
    }
    if (SHOW_CATALOG.test(msg)) {
        await say(`📋 *Nosso Catálogo:*\n\n${catalog}\n\nPara pedir, diga o nome do produto e a quantidade.`);
        return true;
    }

    // "cancelar" e "confirmar" só são sobre o pedido quando existe um pedido com itens.
    const order = await orderService.getActiveOrder(config.id, chatId);
    if (order?.items.length) {
        if (CANCEL.test(msg)) {
            await orderService.updateStatus(order.id, 'cancelled');
            await say('Pedido cancelado. Se precisar de algo, é só chamar!');
            return true;
        }
        if (CONFIRM.test(msg)) {
            const confirmed = await orderService.confirmOrder(order.id, { payment_method: 'pending' });
            await notificationService.create(config.id, 'order', `Novo pedido confirmado de ${pushName || 'Cliente'}`);
            io.emit('newOrder', { sessionId: config.id, order: confirmed });
            await say(`✅ *Pedido confirmado!*\n\n${orderService.formatOrderSummary(confirmed)}\n\nMe envie o endereço de entrega ou diga "retirada".`);
            return true;
        }
    }
    return interpretOrder({ msg, chatId, userMessage, pushName, config, order, say });
}

async function interpretOrder({ msg, chatId, userMessage, pushName, config, order, say }) {
    const products = await catalogService.getAvailableProducts(config.id);
    // Só gasta uma chamada de IA se a mensagem citar algum produto e tiver cara de pedido.
    const words = new Set(msg.match(/[a-z0-9]{3,}/g) || []);
    const mentioned = products.some((p) => (normalize(p.name).match(/[a-z0-9]{3,}/g) || []).some((w) => words.has(w)));
    if (!mentioned || !/\d|\b(quero|queria|manda|me ve|vou querer|adiciona|coloca|um|uma|dois|duas|tres)\b/.test(msg)) return false;

    const parsed = await openRouter.generateJson(
        `Produtos:\n${products.map((p) => `- ${p.name} [ID: ${p.id}]`).join('\n')}

Carrinho: ${order?.items.map((i) => `${i.quantity}x ${i.product_name}`).join(', ') || 'vazio'}
Mensagem do cliente: ${JSON.stringify(userMessage)}

Se o cliente está pedindo produtos da lista, responda {"items":[{"product_id":"ID","quantity":1}]}.
Se for pergunta, cumprimento ou produto fora da lista, responda {"items":[]}.`,
        config.apiKey,
        { model: config.model, maxTokens: 400, track: aiUsage.track(config, 'order') }
    );

    const items = (Array.isArray(parsed.items) ? parsed.items : [])
        .map((i) => ({ product: products.find((p) => p.id === i.product_id), quantity: Math.min(Math.max(parseInt(i.quantity, 10) || 1, 1), 999) }))
        .filter((i) => i.product);
    if (!items.length) return false;

    const target = order || (await orderService.createOrder(config.id, chatId, pushName || ''));
    for (const { product, quantity } of items) {
        await orderService.addItem(target.id, {
            product_id: product.id,
            product_name: product.name,
            quantity,
            unit_price: product.price
        });
    }
    const updated = await orderService.getOrder(target.id);
    await say(`Adicionado: ${items.map((i) => `${i.quantity}x ${i.product.name}`).join(', ')}\n\n${orderService.formatOrderSummary(updated)}\n\nDeseja mais alguma coisa ou posso *confirmar* o pedido?`);
    return true;
}

module.exports = { handle };
