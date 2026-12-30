const catalogService = require('../catalogService');
const orderService = require('../orderService');
const notificationService = require('../notificationService');

const normalize = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const SHOW_CATALOG = /\b(cardapio|menu|catalogo|fazer (um )?pedido|ver (os )?produtos|lista de (produtos|precos)|quais (os )?produtos|o que (voces? )?tem)\b/;
const SHOW_CART = /\b(meu (pedido|carrinho)|ver (o )?(carrinho|pedido)|o que eu pedi|resumo do pedido)\b/;
const CONFIRM = /^(sim,? )?(pode )?(confirmar?|confirmo|finalizar?|fechar)( (o )?pedido)?[.! ]*$/;
const CANCEL = /^(quero )?(cancelar?|desistir)( (o |meu )?pedido)?[.! ]*$/;

/** Atalhos do catálogo que não precisam do Muse. Devolve true se a mensagem já foi respondida. */
async function handle({ chatId, userMessage, pushName, config, say }) {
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
        await say(`*Nosso catálogo*\n\n${catalog}\n\nPara pedir, diga o nome do produto e a quantidade.`);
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
            await notificationService.create(config.id, 'order', `Novo pedido confirmado de ${pushName || 'Cliente'}`, chatId);
            await say(`*Pedido confirmado!*\n\n${orderService.formatOrderSummary(confirmed)}\n\nMe envie o endereço de entrega ou diga "retirada".`);
            return true;
        }
    }
    return false; // o resto é conversa: quem entende e monta o pedido é o Muse
}

module.exports = { handle };
