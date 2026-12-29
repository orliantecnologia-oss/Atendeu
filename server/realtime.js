/**
 * Fachada do Socket.IO que entrega cada evento só para a empresa dona da sessão.
 * Mantém a assinatura io.emit(evento, dados) usada pelos serviços.
 */
class TenantEmitter {
    constructor(io) {
        this.io = io;
        this.resolveCompany = () => null;
    }

    static room(companyId) {
        return `company:${companyId}`;
    }

    emit(event, payload) {
        const sessionId = typeof payload === 'string' ? payload : payload?.sessionId;
        const companyId = payload?.companyId || this.resolveCompany(sessionId);
        if (companyId) this.io.to(TenantEmitter.room(companyId)).emit(event, payload);
    }
}

module.exports = TenantEmitter;
