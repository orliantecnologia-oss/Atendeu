export class Pix {
    private merchantName: string;
    private merchantCity: string;
    private pixKey: string;
    private amount: string | null;
    private txId: string;
    private description: string;

    constructor(
        merchantName: string,
        merchantCity: string,
        pixKey: string,
        amount: number | null = null,
        txId: string = '***',
        description: string = ''
    ) {
        this.merchantName = this.normalize(merchantName, 25);
        this.merchantCity = this.normalize(merchantCity, 15);
        this.pixKey = pixKey;
        this.amount = amount ? amount.toFixed(2) : null;
        this.txId = txId || '***';
        this.description = description;
    }

    private normalize(str: string, limit: number): string {
        return str
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '') // Remove accents
            .substring(0, limit);
    }

    private formatField(id: string, value: string): string {
        const len = value.length.toString().padStart(2, '0');
        return `${id}${len}${value}`;
    }

    private getCRC16(payload: string): string {
        const polynomial = 0x1021;
        let crc = 0xffff;

        for (let i = 0; i < payload.length; i++) {
            crc ^= payload.charCodeAt(i) << 8;
            for (let j = 0; j < 8; j++) {
                if ((crc & 0x8000) !== 0) {
                    crc = (crc << 1) ^ polynomial;
                } else {
                    crc = crc << 1;
                }
            }
        }

        return (crc & 0xffff).toString(16).toUpperCase().padStart(4, '0');
    }

    public getPayload(): string {
        const payloadKey =
            this.formatField('00', 'BR.GOV.BCB.PIX') +
            this.formatField('01', this.pixKey) +
            (this.description ? this.formatField('02', this.description) : '');

        const merchantAccount = this.formatField('26', payloadKey);

        const merchantCategory = '0000'; // MCC - Merchant Category Code (0000 - undefined or valid MCC)
        const transactionCurrency = '986'; // BRL
        const countryCode = 'BR';

        let payload =
            this.formatField('00', '01') + // Format Indicator
            merchantAccount +
            this.formatField('52', merchantCategory) +
            this.formatField('53', transactionCurrency);

        if (this.amount) {
            payload += this.formatField('54', this.amount);
        }

        payload +=
            this.formatField('58', countryCode) +
            this.formatField('59', this.merchantName) +
            this.formatField('60', this.merchantCity) +
            this.formatField('62', this.formatField('05', this.txId)) +
            '6304'; // CRC16 ID and Length placeholder

        payload += this.getCRC16(payload);

        return payload;
    }
}
