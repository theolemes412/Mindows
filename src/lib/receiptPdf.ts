import { jsPDF } from 'jspdf';
import type { ReceiptData } from '../types';
import { formatBRL, formatDateTime } from './api';

function sanitizeFilename(raw: string): string {
  return String(raw || 'venda')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 60);
}

function pdfText(text: string | null | undefined): string {
  return String(text ?? '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, ' ');
}

export function downloadReceiptPdf(receipt: ReceiptData): void {
  const { loja, venda, itens, pagamentos, cancelamento } = receipt;

  const pageWidth = 80; // 80mm thermal receipt width
  const marginX = 5;
  const contentWidth = pageWidth - marginX * 2;
  const rightX = pageWidth - marginX;

  // Measure height using a temporary document so page fits receipt cleanly with no awkward cut
  const measureDoc = new jsPDF({ unit: 'mm', format: [pageWidth, 300] });
  measureDoc.setFont('courier', 'normal');

  let estimatedY = 8;

  measureDoc.setFont('courier', 'bold');
  measureDoc.setFontSize(10);
  const storeLines = measureDoc.splitTextToSize(pdfText(loja).toUpperCase(), contentWidth);
  estimatedY += storeLines.length * 4.5 + 1;

  measureDoc.setFontSize(6.5);
  estimatedY += 4 + 3.5 + 3.5 + 3.5 + 3; // subtitle, venda, data, vendedor, divider

  if (venda.status === 'CANCELADA') {
    measureDoc.setFontSize(7.5);
    const cancelText = `VENDA CANCELADA / ESTORNADA${
      cancelamento?.motivo ? ` - ${pdfText(cancelamento.motivo)}` : ''
    }`;
    const cancelLines = measureDoc.splitTextToSize(cancelText, contentWidth - 4);
    estimatedY += cancelLines.length * 3.5 + 6;
  }

  estimatedY += 5; // items header
  measureDoc.setFontSize(7.5);
  for (const item of itens) {
    const nameLines = measureDoc.splitTextToSize(pdfText(item.nome_produto_snapshot), contentWidth);
    estimatedY += nameLines.length * 3.4 + 4.2;
  }
  estimatedY += 3; // divider

  estimatedY += 4; // subtotal
  if (venda.desconto > 0) estimatedY += 4;
  if (venda.acrescimo > 0) estimatedY += 4;
  estimatedY += 7.5; // total + divider

  estimatedY += 4; // pagamentos header
  estimatedY += pagamentos.length * 4;
  if (venda.troco > 0) estimatedY += 4.5;
  estimatedY += 4; // divider

  estimatedY += 14; // footer

  const pageHeight = Math.max(90, Math.ceil(estimatedY));

  const doc = new jsPDF({
    unit: 'mm',
    format: [pageWidth, pageHeight],
    orientation: 'portrait',
  });

  let y = 8;

  const drawDashedLine = (lineY: number) => {
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    doc.setLineDashPattern([1, 1], 0);
    doc.line(marginX, lineY, rightX, lineY);
    doc.setLineDashPattern([], 0);
  };

  // Header
  doc.setTextColor(15, 23, 42);
  doc.setFont('courier', 'bold');
  doc.setFontSize(10);
  for (const line of storeLines) {
    doc.text(line, pageWidth / 2, y, { align: 'center' });
    y += 4.3;
  }

  doc.setFont('courier', 'bold');
  doc.setFontSize(6.2);
  doc.setTextColor(51, 65, 85);
  doc.text('COMPROVANTE DEMONSTRATIVO - SEM VALIDADE FISCAL', pageWidth / 2, y + 0.5, {
    align: 'center',
  });
  y += 4.2;

  doc.setFont('courier', 'normal');
  doc.setFontSize(7.2);
  doc.text(`Venda: ${pdfText(venda.numero_venda)}`, pageWidth / 2, y, { align: 'center' });
  y += 3.6;
  doc.text(pdfText(formatDateTime(venda.criado_em)), pageWidth / 2, y, { align: 'center' });
  y += 3.6;
  doc.text(`Vendedor: ${pdfText(venda.vendedor_nome || '-')}`, pageWidth / 2, y, {
    align: 'center',
  });
  y += 3.2;

  drawDashedLine(y);
  y += 4;

  // Cancelled banner
  if (venda.status === 'CANCELADA') {
    doc.setFont('courier', 'bold');
    doc.setFontSize(7.2);
    const cancelText = `VENDA CANCELADA / ESTORNADA${
      cancelamento?.motivo ? ` - ${pdfText(cancelamento.motivo)}` : ''
    }`;
    const cancelLines = doc.splitTextToSize(cancelText, contentWidth - 4);
    const boxHeight = cancelLines.length * 3.5 + 3.5;

    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(239, 68, 68);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y - 2, contentWidth, boxHeight, 'FD');

    doc.setTextColor(153, 27, 27);
    let cy = y + 1.2;
    for (const line of cancelLines) {
      doc.text(line, pageWidth / 2, cy, { align: 'center' });
      cy += 3.5;
    }
    y += boxHeight + 1.5;
    doc.setTextColor(15, 23, 42);
  }

  // Items header
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text('ITEM / QTD x UNIT', marginX, y);
  doc.text('TOTAL', rightX, y, { align: 'right' });
  y += 3.6;

  // Items list
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(7.2);
  for (const item of itens) {
    doc.setFont('courier', 'bold');
    const nameLines = doc.splitTextToSize(pdfText(item.nome_produto_snapshot), contentWidth);
    for (const line of nameLines) {
      doc.text(line, marginX, y);
      y += 3.3;
    }

    doc.setFont('courier', 'normal');
    doc.setTextColor(51, 65, 85);
    const qtyLine = `${item.quantidade}x ${pdfText(formatBRL(item.preco_unitario))}${
      item.desconto_rateado > 0 ? ` (-${pdfText(formatBRL(item.desconto_rateado))})` : ''
    }`;
    doc.text(qtyLine, marginX, y);

    doc.setFont('courier', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(pdfText(formatBRL(item.total_item)), rightX, y, { align: 'right' });
    y += 4.2;
  }

  drawDashedLine(y - 1);
  y += 3.2;

  // Totals
  doc.setFont('courier', 'normal');
  doc.setFontSize(7.4);
  doc.text('Subtotal:', marginX, y);
  doc.text(pdfText(formatBRL(venda.subtotal)), rightX, y, { align: 'right' });
  y += 3.8;

  if (venda.desconto > 0) {
    doc.setTextColor(185, 28, 28);
    doc.text('Desconto:', marginX, y);
    doc.text(`- ${pdfText(formatBRL(venda.desconto))}`, rightX, y, { align: 'right' });
    doc.setTextColor(15, 23, 42);
    y += 3.8;
  }

  if (venda.acrescimo > 0) {
    doc.text('Acréscimo:', marginX, y);
    doc.text(`+ ${pdfText(formatBRL(venda.acrescimo))}`, rightX, y, { align: 'right' });
    y += 3.8;
  }

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.2);
  doc.line(marginX, y - 1.5, rightX, y - 1.5);
  y += 2.2;

  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.text('TOTAL:', marginX, y);
  doc.text(pdfText(formatBRL(venda.total_liquido)), rightX, y, { align: 'right' });
  y += 3.5;

  drawDashedLine(y);
  y += 4;

  // Payments
  doc.setFont('courier', 'bold');
  doc.setFontSize(6.8);
  doc.setTextColor(71, 85, 105);
  doc.text('PAGAMENTOS', marginX, y);
  y += 3.6;

  doc.setFont('courier', 'normal');
  doc.setFontSize(7.3);
  doc.setTextColor(15, 23, 42);
  for (const p of pagamentos) {
    const label =
      p.forma === 'DINHEIRO' && p.valor_recebido > p.valor
        ? `${p.forma} (Rec: ${pdfText(formatBRL(p.valor_recebido))})`
        : p.forma;
    doc.text(pdfText(label), marginX, y);
    doc.text(pdfText(formatBRL(p.valor)), rightX, y, { align: 'right' });
    y += 3.8;
  }

  if (venda.troco > 0) {
    doc.setFont('courier', 'bold');
    doc.text('Troco:', marginX, y + 0.5);
    doc.text(pdfText(formatBRL(venda.troco)), rightX, y + 0.5, { align: 'right' });
    y += 4.3;
  }

  drawDashedLine(y - 0.5);
  y += 4;

  // Footer
  doc.setFont('courier', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(100, 116, 139);
  const footerLines = doc.splitTextToSize(
    'Documento nao fiscal emitido apenas para controle interno comercial.',
    contentWidth
  );
  for (const line of footerLines) {
    doc.text(line, pageWidth / 2, y, { align: 'center' });
    y += 3.2;
  }

  doc.save(`nota-fiscal-${sanitizeFilename(venda.numero_venda)}.pdf`);
}
