const dns = require('dns/promises');
const net = require('net');
const { ALLOW_PRIVATE_URLS } = require('../config');

const blocked = new net.BlockList();
[
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
    ['172.16.0.0', 12], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]
].forEach(([ip, prefix]) => blocked.addSubnet(ip, prefix, 'ipv4'));
[['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]].forEach(([ip, prefix]) =>
    blocked.addSubnet(ip, prefix, 'ipv6')
);

function isPrivateAddress(ip) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
    if (mapped) return blocked.check(mapped[1], 'ipv4');
    return blocked.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');
}

/**
 * Aceita apenas http(s) para endereços públicos. Impede que um cliente use webhooks ou
 * mídias para ler arquivos do servidor ou alcançar serviços da rede interna.
 */
async function assertSafeUrl(value, { allowPrivate = ALLOW_PRIVATE_URLS } = {}) {
    let url;
    try {
        url = new URL(String(value));
    } catch {
        throw new Error('URL inválida.');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new Error('A URL deve começar com http:// ou https://.');
    }
    if (allowPrivate) return url.href;

    const host = url.hostname.replace(/^\[|\]$/g, '');
    const addresses = net.isIP(host)
        ? [host]
        : (await dns.lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
    if (addresses.length === 0) throw new Error('Não foi possível localizar o endereço da URL.');
    if (addresses.some(isPrivateAddress)) throw new Error('URL aponta para uma rede interna e foi bloqueada.');
    return url.href;
}

module.exports = { assertSafeUrl, isPrivateAddress };
