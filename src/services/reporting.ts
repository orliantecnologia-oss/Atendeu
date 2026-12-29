import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import QRCode from 'qrcode';
import { FinancialData, Expense, Income, Bill, FinancialItem } from '../types';
import { TelemetryService } from './telemetry';
import { formatDateToBrazilian, formatCurrency } from '../utils/formatters';

export interface ReportData {
    expenses: Expense[];
    incomes: Income[];
    bills: Bill[];
}

export const getFilteredDataForReport = (
    allData: FinancialData,
    startDateStr?: string | null,
    endDateStr?: string | null
): ReportData | null => {
    const sD = startDateStr ? new Date(startDateStr + 'T00:00:00Z') : new Date(0);
    const eD = endDateStr ? new Date(endDateStr + 'T23:59:59Z') : new Date(8640000000000000);

    // Validar apenas se as datas forem fornecidas e inválidas
    if ((startDateStr && isNaN(sD.getTime())) || (endDateStr && isNaN(eD.getTime())) || sD > eD) {
        // Em um app real, lançar erro ou retornar null com mensagem
        console.error('Datas inválidas para gerar relatório.');
        return null;
    }

    const isWithinDateRange = (dateString: string | undefined): boolean => {
        if (!dateString) return false;
        const itemDate = new Date(dateString + 'T00:00:00Z');
        return !isNaN(itemDate.getTime()) && itemDate >= sD && itemDate <= eD;
    };

    return {
        expenses: allData.expenses.filter((item) => isWithinDateRange(item.date)),
        incomes: allData.incomes.filter((item) => isWithinDateRange(item.date)),
        bills: allData.bills.filter((item) => isWithinDateRange(item.dueDate))
    };
};

export const generatePDFReport = (
    reportData: ReportData,
    fullFinancialData: FinancialData,
    filename: string,
    startDateStr?: string | null,
    endDateStr?: string | null
): void => {
    TelemetryService.trackEvent('Report_Generated', { type: 'PDF' });
    const doc = new jsPDF() as any; // Cast to any to avoid type issues with autoTable plugin

    // Header
    doc.setFontSize(18);
    doc.text('Relatório Financeiro Nubol$o', 14, 22);

    doc.setFontSize(11);
    doc.setFont(undefined, 'normal');
    if (startDateStr && endDateStr) {
        doc.text(`Período: ${formatDateToBrazilian(startDateStr)} a ${formatDateToBrazilian(endDateStr)}`, 14, 30);
    } else {
        doc.text(`Todos os Dados Registrados`, 14, 30);
    }

    let finalY = 35;

    // Resumo
    const totalIncomes = reportData.incomes.reduce((sum, item) => sum + item.value, 0);
    const totalExpensesFromItems = reportData.expenses.reduce((sum, item) => sum + item.value, 0);
    const paidBillsInPeriod = reportData.bills.filter((b) => b.paid);
    const totalExpensesFromPaidBills = paidBillsInPeriod.reduce((sum, item) => sum + item.value, 0);
    const totalPeriodExpenses = totalExpensesFromItems + totalExpensesFromPaidBills;
    const netResult = totalIncomes - totalPeriodExpenses;

    autoTable(doc, {
        startY: finalY,
        head: [['Resumo Financeiro (Período Selecionado)', 'Valor']],
        body: [
            ['Total Recebimentos', formatCurrency(totalIncomes)],
            ['Total Saídas (Gastos + Contas Pagas)', formatCurrency(totalPeriodExpenses)],
            ['Saldo do Período', formatCurrency(netResult)]
        ],
        theme: 'grid',
        headStyles: { fillColor: [66, 66, 66] }
    });

    finalY = (doc as any).lastAutoTable.finalY + 10;

    // Incomes Table
    if (reportData.incomes.length > 0) {
        doc.text('Receitas', 14, finalY);
        autoTable(doc, {
            startY: finalY + 2,
            head: [['Data', 'Descrição', 'Fonte', 'Valor']],
            body: reportData.incomes.map((i) => [
                formatDateToBrazilian(i.date),
                i.desc ?? '',
                i.source ?? '',
                formatCurrency(i.value)
            ]),
            headStyles: { fillColor: [46, 204, 113] } // Green
        });
        finalY = (doc as any).lastAutoTable.finalY + 10;
    }

    // Expenses Table
    if (reportData.expenses.length > 0) {
        doc.text('Despesas', 14, finalY);
        autoTable(doc, {
            startY: finalY + 2,
            head: [['Data', 'Descrição', 'Categoria', 'Valor']],
            body: reportData.expenses.map((e) => [
                formatDateToBrazilian(e.date),
                e.desc ?? '',
                e.category ?? '',
                formatCurrency(e.value)
            ]),
            headStyles: { fillColor: [231, 76, 60] } // Red
        });
        finalY = (doc as any).lastAutoTable.finalY + 10;
    }

    // Bills Table
    if (reportData.bills.length > 0) {
        doc.text('Contas', 14, finalY);
        autoTable(doc, {
            startY: finalY + 2,
            head: [['Vencimento', 'Descrição', 'Status', 'Valor']],
            body: reportData.bills.map((b) => [
                formatDateToBrazilian(b.dueDate),
                b.desc,
                b.paid ? 'Pago' : 'Pendente',
                formatCurrency(b.value)
            ]),
            headStyles: { fillColor: [243, 156, 18] } // Orange
        });
        finalY = (doc as any).lastAutoTable.finalY + 10;
    }

    doc.save(filename);
};

export const exportToXLSX = (
    reportData: ReportData,
    fullFinancialData: FinancialData,
    filename: string,
    startDateStr?: string | null,
    endDateStr?: string | null
): void => {
    TelemetryService.trackEvent('Report_Generated', { type: 'XLSX' });

    const wb = XLSX.utils.book_new();

    // Planilha 1: Transações
    const transactionsData = [
        ['Tipo', 'Data', 'Descrição', 'Categoria/Fonte', 'Valor', 'Status'],
        ...reportData.incomes.map((i) => [
            'Receita',
            formatDateToBrazilian(i.date),
            i.desc ?? '',
            i.source ?? '',
            i.value,
            'Confirmado'
        ]),
        ...reportData.expenses.map((e) => [
            'Despesa',
            formatDateToBrazilian(e.date),
            e.desc ?? '',
            e.category ?? '',
            e.value,
            'Confirmado'
        ]),
        ...reportData.bills.map((b) => [
            'Conta',
            formatDateToBrazilian(b.dueDate),
            b.desc,
            'Conta',
            b.value,
            b.paid ? 'Pago' : 'Pendente'
        ])
    ];

    const wsTransactions = XLSX.utils.aoa_to_sheet(transactionsData);
    XLSX.utils.book_append_sheet(wb, wsTransactions, 'Transações');

    // Planilha 2: Resumo
    const totalIncomes = reportData.incomes.reduce((sum, item) => sum + item.value, 0);
    const paidBillsInPeriod = reportData.bills.filter((b) => b.paid);
    const totalExpenses =
        reportData.expenses.reduce((sum, item) => sum + item.value, 0) +
        paidBillsInPeriod.reduce((sum, item) => sum + item.value, 0);

    const summaryData = [
        ['Resumo Financeiro'],
        [
            'Período',
            startDateStr && endDateStr
                ? `${formatDateToBrazilian(startDateStr)} a ${formatDateToBrazilian(endDateStr)}`
                : 'Todo o Período'
        ],
        [''],
        ['Total Receitas', totalIncomes],
        ['Total Despesas', totalExpenses],
        ['Saldo', totalIncomes - totalExpenses]
    ];

    const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumo');

    XLSX.writeFile(wb, filename);
};

export const generateReceiptPDF = (data: {
    payerName: string;
    payerDoc: string;
    payeeName: string;
    payeeDoc: string;
    value: number;
    date: string;
    description: string;
    city: string;
}): void => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a5' });
    const width = doc.internal.pageSize.width;

    // Border
    doc.setLineWidth(0.5);
    doc.rect(5, 5, width - 10, doc.internal.pageSize.height - 10);

    // Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.text('RECIBO', width / 2, 20, { align: 'center' });

    // Value Box
    doc.setFillColor(240, 240, 240);
    doc.rect(width - 60, 25, 50, 12, 'F');
    doc.setFontSize(14);
    doc.text(`R$ ${data.value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`, width - 35, 33, {
        align: 'center'
    });

    doc.setFontSize(12);
    doc.setFont('helvetica', 'normal');

    let y = 50;

    // Content
    const text = `Recebi(emos) de ${data.payerName.toUpperCase()}, CPF/CNPJ ${data.payerDoc}, a importância de ${formatCurrency(data.value)} referente a:`;
    const splitText = doc.splitTextToSize(text, width - 20);
    doc.text(splitText, 10, y);
    y += splitText.length * 6 + 5;

    doc.setFont('helvetica', 'italic');
    const descText = doc.splitTextToSize(data.description, width - 20);
    doc.text(descText, 10, y);
    y += descText.length * 6 + 10;

    doc.setFont('helvetica', 'normal');
    doc.text('Pelo que firmo(amos) o presente recibo para os devidos fins.', 10, y);

    y += 20;
    const dateStr = formatDateToBrazilian(data.date);
    doc.text(`${data.city}, ${dateStr}`, width - 10, y, { align: 'right' });

    y += 25;
    doc.line(width / 2 - 40, y, width / 2 + 40, y);
    doc.text(data.payeeName.toUpperCase(), width / 2, y + 5, { align: 'center' });
    doc.setFontSize(10);
    doc.text(`CPF/CNPJ: ${data.payeeDoc}`, width / 2, y + 10, { align: 'center' });

    doc.save(`Recibo_${data.payerName.split(' ')[0]}_${dateStr}.pdf`);
};

export const generateCarnePDF = async (
    installments: {
        installNum: number;
        dueDate: string;
        value: number;
        qrCodeDataUrl: string;
        copyPasteCode: string;
    }[],
    beneficiary: { name: string; city: string },
    payer: { name: string },
    description: string
): Promise<void> => {
    // Note: To use QRCode inside the PDF we might need to await generation or pass dataURL.
    // In this refactor we assume qrCodeDataUrl is passed correctly.

    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageHeight = doc.internal.pageSize.height;
    const pageWidth = doc.internal.pageSize.width;

    const slipsPerPage = 3;
    const slipHeight = pageHeight / slipsPerPage;

    for (let i = 0; i < installments.length; i++) {
        const inst = installments[i];
        const index = i;

        if (index > 0 && index % slipsPerPage === 0) {
            doc.addPage();
        }

        const yOffset = (index % slipsPerPage) * slipHeight;

        // Dashed line
        if ((index + 1) % slipsPerPage !== 0 && index !== installments.length - 1) {
            doc.setLineDashPattern([2, 2], 0);
            doc.line(0, yOffset + slipHeight, pageWidth, yOffset + slipHeight);
            doc.setLineDashPattern([], 0);
        }

        // --- STUB (Canhoto) ---
        const stubWidth = 60;
        doc.setFontSize(9);
        doc.setFont('helvetica', 'bold');
        doc.text('RECIBO DO PAGADOR', 5, yOffset + 10);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.text(`Beneficiário: ${beneficiary.name.substring(0, 18)}`, 5, yOffset + 20);
        doc.text(`Vencimento: ${formatDateToBrazilian(inst.dueDate)}`, 5, yOffset + 28);
        doc.text(`Valor: ${formatCurrency(inst.value)}`, 5, yOffset + 36);
        doc.text(`Parcela: ${inst.installNum}/${installments.length}`, 5, yOffset + 44);

        doc.line(stubWidth, yOffset + 5, stubWidth, yOffset + slipHeight - 5);

        // --- SLIP (Lâmina) ---
        const slipX = stubWidth + 5;

        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.text('CARNÊ DE PAGAMENTO PIX', slipX, yOffset + 12);

        // Box 1
        doc.rect(slipX, yOffset + 18, pageWidth - slipX - 10, 15);
        doc.setFontSize(8);
        doc.text('Vencimento', slipX + 2, yOffset + 22);
        doc.text('Valor do Documento', pageWidth - 45, yOffset + 22);

        doc.setFontSize(12);
        doc.text(formatDateToBrazilian(inst.dueDate) || '', slipX + 2, yOffset + 30);
        doc.text(formatCurrency(inst.value), pageWidth - 45, yOffset + 30);

        // Box 2
        doc.rect(slipX, yOffset + 35, pageWidth - slipX - 10, 30);
        doc.setFontSize(8);
        doc.text('Beneficiário', slipX + 2, yOffset + 39);
        doc.setFont('helvetica', 'bold');
        doc.text(beneficiary.name, slipX + 2, yOffset + 44);

        doc.setFont('helvetica', 'normal');
        doc.text('Pagador', slipX + 2, yOffset + 50);
        doc.text(payer.name, slipX + 2, yOffset + 55);

        doc.text('Descrição / Instruções', slipX + 2, yOffset + 60);
        doc.text(`${description} - Parcela ${inst.installNum} de ${installments.length}`, slipX + 2, yOffset + 64);

        if (inst.qrCodeDataUrl) {
            doc.addImage(inst.qrCodeDataUrl, 'PNG', pageWidth - 45, yOffset + 36, 28, 28);
        }

        doc.setFontSize(7);
        doc.setFont('courier', 'normal');
        const splitCode = doc.splitTextToSize(inst.copyPasteCode, pageWidth - slipX - 10);
        doc.text(splitCode, slipX, yOffset + 70);
    }

    doc.save(`Carne_Pix_${payer.name.split(' ')[0]}.pdf`);
};
