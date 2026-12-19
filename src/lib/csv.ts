export interface ParsedCsvProductRow {
  linha: number;
  codigo_qr: string;
  nome: string;
  categoria: string;
  fabricante: string;
  descricao: string;
  preco_compra: number;
  preco_venda: number;
  estoque_atual: number;
  estoque_minimo: number;
  erros: string[];
  duplicado?: boolean;
}

const HEADER_ALIASES: Record<string, keyof Omit<ParsedCsvProductRow, 'linha' | 'erros' | 'duplicado'>> = {
  codigo_qr: 'codigo_qr',
  codigoqr: 'codigo_qr',
  codigo: 'codigo_qr',
  cod: 'codigo_qr',
  codigo_interno: 'codigo_qr',
  qr: 'codigo_qr',
  qrcode: 'codigo_qr',
  sku: 'codigo_qr',
  ean: 'codigo_qr',
  barcode: 'codigo_qr',
  nome: 'nome',
  nome_produto: 'nome',
  produto: 'nome',
  titulo: 'nome',
  item: 'nome',
  categoria: 'categoria',
  grupo: 'categoria',
  departamento: 'categoria',
  category: 'categoria',
  fabricante: 'fabricante',
  marca: 'fabricante',
  origem: 'fabricante',
  brand: 'fabricante',
  descricao: 'descricao',
  detalhes: 'descricao',
  observacao: 'descricao',
  obs: 'descricao',
  description: 'descricao',
  preco_compra: 'preco_compra',
  precocompra: 'preco_compra',
  valor_compra: 'preco_compra',
  custo: 'preco_compra',
  preco_custo: 'preco_compra',
  compra: 'preco_compra',
  preco_venda: 'preco_venda',
  precovenda: 'preco_venda',
  valor_venda: 'preco_venda',
  preco: 'preco_venda',
  valor: 'preco_venda',
  venda: 'preco_venda',
  price: 'preco_venda',
  estoque_atual: 'estoque_atual',
  estoqueatual: 'estoque_atual',
  estoque_inicial: 'estoque_atual',
  estoque: 'estoque_atual',
  quantidade: 'estoque_atual',
  qtd: 'estoque_atual',
  qtde: 'estoque_atual',
  stock: 'estoque_atual',
  estoque_minimo: 'estoque_minimo',
  estoqueminimo: 'estoque_minimo',
  minimo: 'estoque_minimo',
  qtd_minima: 'estoque_minimo',
  min_stock: 'estoque_minimo',
};

function normalizeHeader(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function parseFlexibleNumber(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '');
  if (!cleaned) return NaN;

  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  let normalized = cleaned;
  if (hasComma && hasDot) {
    // Whichever appears last is the decimal separator
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    normalized = cleaned.replace(',', '.');
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? num : NaN;
}

function detectDelimiter(headerLine: string): string {
  let semicolons = 0;
  let commas = 0;
  let tabs = 0;
  let inQuotes = false;

  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ';') semicolons++;
      else if (ch === ',') commas++;
      else if (ch === '\t') tabs++;
    }
  }

  if (tabs > semicolons && tabs > commas) return '\t';
  if (semicolons >= commas && semicolons > 0) return ';';
  return ',';
}

function parseCsvMatrix(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

export function parseProductsCsv(
  rawText: string,
  existingQrCodes: Set<string>
): { rows: ParsedCsvProductRow[]; error?: string } {
  const cleanedText = rawText.replace(/^\uFEFF/, '');
  const firstLine = cleanedText.split(/\r?\n/, 1)[0] || '';
  if (!firstLine.trim()) {
    return { rows: [], error: 'O arquivo CSV está vazio.' };
  }

  const delimiter = detectDelimiter(firstLine);
  const matrix = parseCsvMatrix(cleanedText, delimiter);
  if (matrix.length < 2) {
    return {
      rows: [],
      error: 'O arquivo precisa ter uma linha de cabeçalho e pelo menos uma linha de produto.',
    };
  }

  if (matrix.length - 1 > 1000) {
    return {
      rows: [],
      error: 'Limite máximo de 1.000 produtos por arquivo CSV.',
    };
  }

  const headers = matrix[0].map((h) => HEADER_ALIASES[normalizeHeader(h)] || null);
  const hasQr = headers.includes('codigo_qr');
  const hasNome = headers.includes('nome');
  const hasPreco = headers.includes('preco_venda');

  if (!hasQr || !hasNome || !hasPreco) {
    return {
      rows: [],
      error:
        'Cabeçalhos obrigatórios não encontrados. Inclua pelo menos: codigo_qr, nome e preco_venda (ou baixe o modelo CSV).',
    };
  }

  const seenInFile = new Set<string>();
  const parsed: ParsedCsvProductRow[] = [];

  for (let i = 1; i < matrix.length; i++) {
    const rawRow = matrix[i];
    const obj: Record<string, string> = {};

    headers.forEach((key, colIdx) => {
      if (key) {
        obj[key] = (rawRow[colIdx] ?? '').trim();
      }
    });

    const erros: string[] = [];
    const codigo_qr = obj.codigo_qr || '';
    const nome = obj.nome || '';
    const categoria = obj.categoria || '';
    const fabricante = obj.fabricante || '';
    const descricao = obj.descricao || '';

    const precoCompraRaw = obj.preco_compra;
    const precoVendaRaw = obj.preco_venda;
    const estoqueAtualRaw = obj.estoque_atual;
    const estoqueMinimoRaw = obj.estoque_minimo;

    const preco_compra = precoCompraRaw ? parseFlexibleNumber(precoCompraRaw) : 0;
    const preco_venda = parseFlexibleNumber(precoVendaRaw);
    const estoque_atual = estoqueAtualRaw ? parseFlexibleNumber(estoqueAtualRaw) : 0;
    const estoque_minimo = estoqueMinimoRaw ? parseFlexibleNumber(estoqueMinimoRaw) : 5;

    if (!codigo_qr) erros.push('Código QR vazio');
    if (!nome) erros.push('Nome vazio');
    if (Number.isNaN(preco_venda) || preco_venda <= 0) erros.push('Preço de venda inválido');
    if (Number.isNaN(preco_compra) || preco_compra < 0) erros.push('Preço de compra inválido');
    if (Number.isNaN(estoque_atual) || estoque_atual < 0 || !Number.isInteger(estoque_atual)) {
      erros.push('Estoque inicial inválido');
    }
    if (Number.isNaN(estoque_minimo) || estoque_minimo < 0 || !Number.isInteger(estoque_minimo)) {
      erros.push('Estoque mínimo inválido');
    }

    let duplicado = false;
    if (codigo_qr) {
      if (existingQrCodes.has(codigo_qr)) {
        duplicado = true;
      } else if (seenInFile.has(codigo_qr)) {
        erros.push('Código QR repetido no CSV');
      } else {
        seenInFile.add(codigo_qr);
      }
    }

    parsed.push({
      linha: i + 1,
      codigo_qr,
      nome,
      categoria,
      fabricante,
      descricao,
      preco_compra: Number.isNaN(preco_compra) ? 0 : Math.round(preco_compra * 100) / 100,
      preco_venda: Number.isNaN(preco_venda) ? 0 : Math.round(preco_venda * 100) / 100,
      estoque_atual: Number.isNaN(estoque_atual) ? 0 : estoque_atual,
      estoque_minimo: Number.isNaN(estoque_minimo) ? 5 : estoque_minimo,
      erros,
      duplicado,
    });
  }

  return { rows: parsed };
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (safe.includes(';') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function downloadProductCsvTemplate(): void {
  const headers = [
    'codigo_qr',
    'nome',
    'categoria',
    'fabricante',
    'descricao',
    'preco_compra',
    'preco_venda',
    'estoque_atual',
    'estoque_minimo',
  ];
  const samples = [
    [
      'ELEC-FONE-101',
      'Fone Bluetooth Wireless Pro',
      'Áudio & Fones',
      'SoundMax',
      'Bluetooth 5.3 com estojo carregador',
      '85,00',
      '149,90',
      '10',
      '3',
    ],
    [
      'ELEC-CABO-102',
      'Cabo USB-C Turbo 2 metros',
      'Cabos & Energia',
      'PowerLink',
      'Nylon trançado 60W carga rápida',
      '18,50',
      '39,90',
      '25',
      '8',
    ],
  ];

  const lines = [
    headers.join(';'),
    ...samples.map((row) => row.map(escapeCsvCell).join(';')),
  ];
  const csvContent = `\uFEFF${lines.join('\r\n')}\r\n`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'modelo-importacao-produtos.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
