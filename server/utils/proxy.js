const { HttpsProxyAgent } = require('https-proxy-agent');

/** Máquinas de agentes só saem para a internet por um proxy; o WhatsApp precisa passar por ele também. */
function proxyAgent(env = process.env) {
    const url = env.MULTBOT_PROXY || env.HTTPS_PROXY || env.https_proxy || env.ALL_PROXY || env.all_proxy || env.HTTP_PROXY || env.http_proxy;
    return /^https?:\/\//i.test(url || '') ? new HttpsProxyAgent(url) : undefined;
}

module.exports = { proxyAgent };
