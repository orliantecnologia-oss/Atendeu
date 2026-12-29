/** Barramento interno: os serviços avisam o que aconteceu sem conhecer quem reage. */
const { EventEmitter } = require('events');

const bus = new EventEmitter();
const publish = (type, sessionId, chatId, data = {}) => bus.emit('event', { type, sessionId, chatId, data });

module.exports = { bus, publish };
