const express = require('express');
const path = require('path');
const { EfiPay } = require('sdk-node-apis-efi');
const db = require('../db/database');
const { requireAuth } = require('../middleware/tenant');
const { CERTS_DIR } = require('../config');

const router = express.Router();

module.exports = (io) => {
    const PLAN_DAYS = {
        monthly: 30,
        quarterly: 90,
        semiannual: 180,
        annual: 365
    };

    const PLAN_PRICES = {
        monthly: '97.00',
        semiannual: '297.00',
        annual: '497.00'
    };

    /** Estende a assinatura uma única vez por cobrança, mesmo com avisos repetidos. */
    async function settleInvoice(txid) {
        const { changes } = await db.run("UPDATE invoices SET status = 'paid' WHERE txid = ? AND status = 'pending'", [
            txid
        ]);
        if (!changes) return null;
        const invoice = await db.get('SELECT company_id, plan_id FROM invoices WHERE txid = ?', [txid]);
        const ms = PLAN_DAYS[invoice.plan_id] * 24 * 60 * 60 * 1000;
        await db.run(
            'UPDATE companies SET trial_ends_at = MAX(COALESCE(trial_ends_at, 0), ?) + ?, plan_id = ? WHERE id = ?',
            [Date.now(), ms, invoice.plan_id, invoice.company_id]
        );
        const company = await db.get('SELECT trial_ends_at FROM companies WHERE id = ?', [invoice.company_id]);
        const event = { companyId: invoice.company_id, planId: invoice.plan_id, expiresAt: company?.trial_ends_at };
        io.emit('payment_success', event);
        return event;
    }

    // ======================================
    // Efí Pay Dynamic Configuration
    // ======================================
    async function getEfiInstance() {
        const settings = await db.all('SELECT * FROM admin_settings');
        const config = settings.reduce((acc, curr) => {
            acc[curr.key] = curr.value;
            return acc;
        }, {});

        const options = {
            sandbox: config.efipay_sandbox === 'true',
            client_id: config.efipay_client_id,
            client_secret: config.efipay_client_secret,
            certificate: path.join(CERTS_DIR, path.basename(config.efipay_cert_file || 'certificado_producao.p12'))
        };

        return {
            efi: new EfiPay(options),
            pix_key: config.efipay_pix_key
        };
    }

    // ======================================
    // CONFIGURAÇÃO PÚBLICA (Para o Frontend)
    // ======================================
    router.get('/config', async (req, res) => {
        try {
            const settingsRows = await db.all('SELECT * FROM admin_settings');
            const config = settingsRows.reduce((acc, curr) => {
                acc[curr.key] = curr.value;
                return acc;
            }, {});

            res.json({
                card_active: config.efipay_card_active === 'true',
                account_id: config.efipay_account_id || null,
                prices: {
                    monthly: config.price_monthly || '97.00',
                    semiannual: config.price_semiannual || '297.00',
                    annual: config.price_annual || '497.00'
                }
            });
        } catch (err) {
            res.status(500).json({ error: 'Erro ao buscar configurações de pagamento' });
        }
    });

    // ======================================
    // CHECKOUT DE CARTÃO DE CRÉDITO (Autenticado)
    // ======================================
    router.post('/checkout/card', requireAuth, async (req, res) => {
        try {
            const { companyId } = req.user;
            const { plan_id, payment_token, customer } = req.body;

            console.log(`[Checkout Cartão] Iniciando para Empresa: ${companyId}, Plano: ${plan_id}`);

            if (!Object.hasOwn(PLAN_PRICES, plan_id)) {
                return res.status(400).json({ error: 'Plano inválido.' });
            }

            if (!customer?.name || !customer.cpf || !customer.phone || !customer.birth) {
                return res.status(400).json({ error: 'Preencha os dados do titular do cartão.' });
            }

            if (!payment_token) {
                return res.status(400).json({ error: 'Token de pagamento ausente.' });
            }

            // Busca configurações dinâmicas de preços
            const settingsRows = await db.all('SELECT * FROM admin_settings');
            const config = settingsRows.reduce((acc, curr) => {
                acc[curr.key] = curr.value;
                return acc;
            }, {});

            const value = Number(config[`price_${plan_id}`] || PLAN_PRICES[plan_id]).toFixed(2);
            // Efí espera valor em centavos (inteiro) para cartão?
            // Na verdade, no createOneStepCharge o valor é passado como inteiro (ex: 100 = R$ 1,00)
            const valueCents = Math.round(parseFloat(value) * 100);

            const { efi } = await getEfiInstance();

            const body = {
                payment: {
                    credit_card: {
                        installments: 1, // Por enquanto apenas à vista
                        payment_token: payment_token,
                        customer: {
                            name: customer.name,
                            email: customer.email,
                            cpf: customer.cpf.replace(/\D/g, ''),
                            birth: customer.birth, // YYYY-MM-DD
                            phone_number: customer.phone.replace(/\D/g, '')
                        },
                        billing_address: customer.billing_address || {
                            street: 'Rua das Flores',
                            number: 100,
                            neighborhood: 'Centro',
                            zipcode: '01001000',
                            city: 'São Paulo',
                            state: 'SP'
                        }
                    }
                },
                items: [
                    {
                        name: `Assinatura Multi Bot AI - Plano ${plan_id}`,
                        value: valueCents,
                        amount: 1
                    }
                ]
            };

            const response = await efi.createOneStepCharge(body);

            if (response.code === 200 && ['approved', 'paid'].includes(response.data.status)) {
                const txid = String(response.data.charge_id);
                await db.run(
                    "INSERT INTO invoices (txid, company_id, plan_id, status, amount, created_at) VALUES (?, ?, ?, 'pending', ?, ?)",
                    [txid, companyId, plan_id, value, Date.now()]
                );
                await settleInvoice(txid);

                return res.json({ success: true, message: 'Pagamento aprovado com sucesso!' });
            } else {
                // Se não foi aprovado na hora (ex: em análise ou negado)
                return res.status(400).json({
                    error: 'Pagamento não aprovado.',
                    details: response.data?.status || 'Consulte sua operadora de cartão.'
                });
            }
        } catch (err) {
            console.error('[Efí Checkout Cartão] Erro:', err.response?.data || err);
            res.status(500).json({ error: 'Erro ao processar pagamento via cartão.' });
        }
    });

    // ======================================
    // GERADOR DE PIX / CHECKOUT (Autenticado)
    // ======================================
    router.post('/checkout/pix', requireAuth, async (req, res) => {
        try {
            const { companyId } = req.user;
            const { plan_id } = req.body;
            console.log(`[Checkout] Iniciando para Empresa: ${companyId}, Plano: ${plan_id}`);

            if (!Object.hasOwn(PLAN_PRICES, plan_id)) {
                console.warn(`[Checkout] Plano inválido recebido: ${plan_id}`);
                return res.status(400).json({ error: 'Plano inválido.' });
            }

            // Busca configurações dinâmicas de preços
            const settingsRows = await db.all('SELECT * FROM admin_settings');
            const config = settingsRows.reduce((acc, curr) => {
                acc[curr.key] = curr.value;
                return acc;
            }, {});

            const value = Number(config[`price_${plan_id}`] || PLAN_PRICES[plan_id]).toFixed(2);
            console.log(`[Checkout] Valor recuperado: ${value}`);

            const { efi, pix_key } = await getEfiInstance();
            console.log(`[Checkout] Instância Efí criada. Chave PIX: ${pix_key ? 'OK' : 'MISSING'}`);

            if (!pix_key || !pix_key.trim()) {
                return res.status(400).json({ error: 'O administrador ainda não configurou uma Chave PIX.' });
            }

            // Cria a cobrança Imediata na Efí
            const body = {
                calendario: { expiracao: 3600 },
                valor: { original: value },
                chave: pix_key,
                infoAdicionais: [
                    { nome: 'Empresa ID', valor: companyId },
                    { nome: 'Plano', valor: plan_id }
                ]
            };

            console.log('[Checkout] Chamando efi.pixCreateImmediateCharge...');
            const cobResponse = await efi.pixCreateImmediateCharge(body);
            console.log('[Checkout] Resposta pixCreateImmediateCharge recebida.');

            if (!cobResponse.txid) {
                console.error(
                    '[Checkout] Erro: TXID ausente na resposta da Efí. Resposta completa:',
                    JSON.stringify(cobResponse)
                );
                throw new Error('Falha ao obter TXID do PIX.');
            }

            console.log('[Checkout] TXID Gerado. Tentando gerar QR Code com as novas permissões de escopo...');

            const txid = cobResponse.txid;
            const locId = cobResponse.loc.id;
            console.log(`[Checkout] TXID: ${txid}, LocID: ${locId}`);

            let qrCodeResponse = { qrcode: '', imagemQrcode: '', linkVisualizacao: '' };

            // Gera o QR Code Efetivo (Soft Fail se for erro de Escopo/Permissão)
            try {
                console.log('[Checkout] Chamando efi.pixGenerateQRCode...');
                qrCodeResponse = await efi.pixGenerateQRCode({ id: locId });
                console.log('[Checkout] QR Code gerado com sucesso.');
            } catch (qrErr) {
                console.error(
                    '[Checkout] Aviso: Falha ao gerar imagem do QR Code:',
                    qrErr.response?.data || qrErr.message
                );
                // Se falhar a imagem, tentamos pelo menos prover a localização/link se existirem na cobResponse
                qrCodeResponse.qrcode = cobResponse.pixCopiaECola || '';
                qrCodeResponse.linkVisualizacao = cobResponse.location || cobResponse.loc?.location || '';
                console.log(
                    `[Checkout] Fallback aplicado. PixCopiaECola: ${qrCodeResponse.qrcode ? 'Presente' : 'Ausente'}`
                );
            }

            // Salva a intenção de compra no banco
            await db.run(
                'INSERT INTO invoices (txid, company_id, plan_id, amount, created_at) VALUES (?, ?, ?, ?, ?)',
                [txid, companyId, plan_id, value, Date.now()]
            );

            res.json({
                txid: txid,
                qrcode: qrCodeResponse.qrcode,
                qrcodeBase64: qrCodeResponse.imagemQrcode,
                link: qrCodeResponse.linkVisualizacao
            });
        } catch (err) {
            console.error('[Efí Checkout] Erro Crítico:', err.response?.data || err);

            let errorMsg = 'Erro interno no servidor de pagamento';

            if (err.response?.data?.error_description) {
                errorMsg = err.response.data.error_description;
            } else if (err.message) {
                errorMsg = err.message;
            } else if (typeof err === 'string') {
                errorMsg = err;
            }

            res.status(500).json({ error: `Erro ao gerar o Pagamento PIX: ${errorMsg}` });
        }
    });

    // ======================================
    // WEBHOOK DE CONFIRMAÇÃO (Público, recebe da EFI)
    // ======================================
    // A URL de Webhook deve ser configurada no painel Efí para apontar para https://seu-dominio/api/payment/webhook/efi
    // A Efí acrescenta "/pix" ao endereço cadastrado, por isso as duas rotas.
    router.post(['/webhook/efi', '/webhook/efi/pix'], async (req, res) => {
        const events = Array.isArray(req.body?.pix) ? req.body.pix.slice(0, 50) : [];
        for (const { txid } of events) {
            if (typeof txid !== 'string') continue;
            const invoice = await db.get("SELECT amount FROM invoices WHERE txid = ? AND status = 'pending'", [txid]);
            if (!invoice) continue;

            // Esta rota é pública: o aviso só indica o que conferir. Quem confirma o pagamento é a API da Efí.
            const { efi } = await getEfiInstance();
            const charge = await efi.pixDetailCharge({ txid });
            const paid =
                charge.status === 'CONCLUIDA' &&
                (!invoice.amount || Number(charge.valor?.original) >= Number(invoice.amount));
            if (!paid) {
                console.warn(`[Pagamento] Aviso para ${txid} sem pagamento confirmado na Efí.`);
                continue;
            }
            const event = await settleInvoice(txid);
            if (event) console.log(`[Pagamento] ${txid} confirmado. Empresa ${event.companyId} renovada.`);
        }
        res.status(200).send('OK');
    });

    return router;
};
