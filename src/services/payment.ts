// --- PIX Generation Helper Functions ---

// CRC16-CCITT (Kermit)
function crc16ccitt(data: string): string {
    let crc = 0xffff;
    for (let i = 0; i < data.length; i++) {
        crc ^= data.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) {
            crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
        }
    }
    return (crc & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

// Normaliza texto removendo acentos e caracteres especiais
function normalizePixText(text: string): string {
    if (!text) return '';
    return text
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9\s.,*+@_-]/g, '')
        .trim();
}

// Adiciona ID, Tamanho (2 dígitos) e Valor a uma string
function formatPixField(id: string, value: string): string {
    if (!value) return '';
    const length = value.length.toString().padStart(2, '0');
    return `${id}${length}${value}`;
}

export function generatePixPayload(
    key: string,
    name: string,
    city: string,
    amount: number | null,
    identifier: string,
    description: string
): string {
    const normKey = key.trim();
    const normName = normalizePixText(name).substring(0, 25).toUpperCase();
    const normCity = normalizePixText(city).substring(0, 15).toUpperCase();
    const normDesc = normalizePixText(description).substring(0, 72);
    const normId = normalizePixText(identifier) || '***';

    const payloadFormatIndicator = '000201'; // ID 00
    const merchantAccountInfo =
        formatPixField('00', 'br.gov.bcb.pix') + // GUI - ID 00
        formatPixField('01', normKey) + // Chave PIX - ID 01
        (normDesc ? formatPixField('02', normDesc) : ''); // Descrição - ID 02 (Opcional)
    const merchantAccountInfoComplete = formatPixField('26', merchantAccountInfo); // ID 26

    const merchantCategoryCode = '52040000'; // ID 52 (0000 = Não especificado/Genérico)
    const transactionCurrency = '5303986'; // ID 53 (986 = BRL - Real Brasileiro)

    let transactionAmount = '';
    if (amount && amount > 0) {
        transactionAmount = formatPixField('54', amount.toFixed(2));
    }

    const countryCode = '5802BR'; // ID 58
    const merchantNameField = formatPixField('59', normName); // ID 59 (Obrigatório)
    const merchantCityField = formatPixField('60', normCity); // ID 60 (Obrigatório)

    const additionalDataField = formatPixField('05', normId); // TXID - ID 05 (Obrigatório)
    const additionalDataFieldComplete = formatPixField('62', additionalDataField); // ID 62

    // Monta o payload base (sem CRC)
    const payloadBase =
        payloadFormatIndicator +
        merchantAccountInfoComplete +
        merchantCategoryCode +
        transactionCurrency +
        transactionAmount +
        countryCode +
        merchantNameField +
        merchantCityField +
        additionalDataFieldComplete;

    // Calcula o CRC16 e adiciona ao final
    const crcInput = payloadBase + '6304'; // ID 63 + Tamanho 04
    const crcResult = crc16ccitt(crcInput);

    return crcInput + crcResult;
}
