/** Conta as mudanças que não passam pelo banco (conexão, QR Code, listas em memória), para o painel saber quando reler. */
let count = 0;
module.exports = { bump: () => ++count, value: () => count };
