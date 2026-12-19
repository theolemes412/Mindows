import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'sistema_comercial.sqlite');

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS configuracoes (
      chave TEXT PRIMARY KEY,
      valor TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS usuarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL,
      usuario TEXT NOT NULL UNIQUE,
      senha_hash TEXT NOT NULL,
      papel TEXT NOT NULL CHECK(papel IN ('ADMIN', 'VENDEDOR')),
      ativo INTEGER NOT NULL DEFAULT 1,
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS sessoes (
      token TEXT PRIMARY KEY,
      usuario_id INTEGER NOT NULL,
      expira_em TEXT NOT NULL,
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS vendedores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario_id INTEGER NOT NULL UNIQUE,
      nome_completo TEXT NOT NULL,
      cpf TEXT NOT NULL UNIQUE,
      percentual_comissao REAL NOT NULL DEFAULT 3.00,
      pode_gerenciar_estoque INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ATIVO' CHECK(status IN ('ATIVO', 'BLOQUEADO')),
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (usuario_id) REFERENCES usuarios(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS categorias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nome TEXT NOT NULL UNIQUE,
      descricao TEXT DEFAULT '',
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS produtos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo_interno TEXT NOT NULL UNIQUE,
      nome TEXT NOT NULL,
      codigo_qr TEXT NOT NULL UNIQUE,
      categoria_id INTEGER,
      fabricante TEXT NOT NULL DEFAULT '',
      descricao TEXT NOT NULL DEFAULT '',
      preco_compra REAL NOT NULL DEFAULT 0,
      preco_venda REAL NOT NULL,
      estoque_atual INTEGER NOT NULL DEFAULT 0,
      estoque_minimo INTEGER NOT NULL DEFAULT 5,
      status TEXT NOT NULL DEFAULT 'ATIVO' CHECK(status IN ('ATIVO', 'INATIVO')),
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (categoria_id) REFERENCES categorias(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_produtos_qr ON produtos(codigo_qr);
    CREATE INDEX IF NOT EXISTS idx_produtos_status ON produtos(status);

    CREATE TABLE IF NOT EXISTS estoque_movimentacoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      produto_id INTEGER NOT NULL,
      tipo TEXT NOT NULL CHECK(tipo IN (
        'ENTRADA',
        'SAIDA_VENDA',
        'SAIDA_AVARIA',
        'SAIDA_PERDA',
        'SAIDA_AJUSTE',
        'SAIDA_DEVOLUCAO',
        'SAIDA_OUTROS',
        'ESTORNO_CANCELAMENTO'
      )),
      quantidade INTEGER NOT NULL,
      estoque_anterior INTEGER NOT NULL,
      estoque_posterior INTEGER NOT NULL,
      motivo TEXT NOT NULL DEFAULT '',
      referencia_id INTEGER,
      responsavel_usuario_id INTEGER,
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (produto_id) REFERENCES produtos(id),
      FOREIGN KEY (responsavel_usuario_id) REFERENCES usuarios(id)
    );

    CREATE INDEX IF NOT EXISTS idx_estoque_mov_produto ON estoque_movimentacoes(produto_id);
    CREATE INDEX IF NOT EXISTS idx_estoque_mov_data ON estoque_movimentacoes(criado_em);

    CREATE TABLE IF NOT EXISTS caixas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendedor_id INTEGER NOT NULL,
      valor_inicial REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'ABERTO' CHECK(status IN ('ABERTO', 'FECHADO')),
      aberto_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      fechado_em TEXT,
      saldo_esperado_dinheiro REAL,
      valor_contado_dinheiro REAL,
      diferenca REAL,
      justificativa_divergencia TEXT DEFAULT '',
      total_dinheiro REAL NOT NULL DEFAULT 0,
      total_pix REAL NOT NULL DEFAULT 0,
      total_cartao REAL NOT NULL DEFAULT 0,
      total_outros REAL NOT NULL DEFAULT 0,
      total_entradas REAL NOT NULL DEFAULT 0,
      total_retiradas REAL NOT NULL DEFAULT 0,
      quantidade_vendas INTEGER NOT NULL DEFAULT 0,
      total_geral_vendido REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (vendedor_id) REFERENCES vendedores(id)
    );

    CREATE INDEX IF NOT EXISTS idx_caixas_vendedor_status ON caixas(vendedor_id, status);

    CREATE TABLE IF NOT EXISTS caixa_movimentacoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      caixa_id INTEGER NOT NULL,
      tipo TEXT NOT NULL CHECK(tipo IN ('ABERTURA', 'VENDA', 'ENTRADA_MANUAL', 'RETIRADA', 'ESTORNO')),
      forma_pagamento TEXT DEFAULT 'DINHEIRO',
      valor REAL NOT NULL,
      descricao TEXT NOT NULL DEFAULT '',
      referencia_id INTEGER,
      usuario_id INTEGER,
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (caixa_id) REFERENCES caixas(id),
      FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS vendas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      numero_venda TEXT NOT NULL UNIQUE,
      caixa_id INTEGER NOT NULL,
      vendedor_id INTEGER NOT NULL,
      subtotal REAL NOT NULL,
      desconto REAL NOT NULL DEFAULT 0,
      acrescimo REAL NOT NULL DEFAULT 0,
      total_liquido REAL NOT NULL,
      troco REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'CONCLUIDA' CHECK(status IN ('CONCLUIDA', 'CANCELADA')),
      idempotency_key TEXT UNIQUE,
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (caixa_id) REFERENCES caixas(id),
      FOREIGN KEY (vendedor_id) REFERENCES vendedores(id)
    );

    CREATE INDEX IF NOT EXISTS idx_vendas_vendedor ON vendas(vendedor_id);
    CREATE INDEX IF NOT EXISTS idx_vendas_data ON vendas(criado_em);

    CREATE TABLE IF NOT EXISTS venda_itens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      venda_id INTEGER NOT NULL,
      produto_id INTEGER NOT NULL,
      nome_produto_snapshot TEXT NOT NULL,
      codigo_qr_snapshot TEXT NOT NULL,
      quantidade INTEGER NOT NULL,
      preco_unitario REAL NOT NULL,
      desconto_rateado REAL NOT NULL DEFAULT 0,
      total_item REAL NOT NULL,
      FOREIGN KEY (venda_id) REFERENCES vendas(id),
      FOREIGN KEY (produto_id) REFERENCES produtos(id)
    );

    CREATE TABLE IF NOT EXISTS pagamentos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      venda_id INTEGER NOT NULL,
      forma TEXT NOT NULL CHECK(forma IN ('DINHEIRO', 'PIX', 'CARTAO', 'OUTROS')),
      valor REAL NOT NULL,
      valor_recebido REAL NOT NULL DEFAULT 0,
      troco REAL NOT NULL DEFAULT 0,
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (venda_id) REFERENCES vendas(id)
    );

    CREATE TABLE IF NOT EXISTS comissao_pagamentos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      vendedor_id INTEGER NOT NULL,
      valor_total REAL NOT NULL,
      observacao TEXT DEFAULT '',
      responsavel_usuario_id INTEGER NOT NULL,
      pago_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (vendedor_id) REFERENCES vendedores(id),
      FOREIGN KEY (responsavel_usuario_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS comissoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      venda_id INTEGER NOT NULL,
      venda_item_id INTEGER NOT NULL,
      vendedor_id INTEGER NOT NULL,
      valor_base REAL NOT NULL,
      percentual_aplicado REAL NOT NULL,
      valor_comissao REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDENTE' CHECK(status IN ('PENDENTE', 'PAGA', 'ESTORNADA')),
      pagamento_comissao_id INTEGER,
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (venda_id) REFERENCES vendas(id),
      FOREIGN KEY (venda_item_id) REFERENCES venda_itens(id),
      FOREIGN KEY (vendedor_id) REFERENCES vendedores(id),
      FOREIGN KEY (pagamento_comissao_id) REFERENCES comissao_pagamentos(id)
    );

    CREATE INDEX IF NOT EXISTS idx_comissoes_vendedor_status ON comissoes(vendedor_id, status);

    CREATE TABLE IF NOT EXISTS cancelamentos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      venda_id INTEGER NOT NULL,
      motivo TEXT NOT NULL,
      tipo TEXT NOT NULL DEFAULT 'CANCELAMENTO' CHECK(tipo IN ('CANCELAMENTO', 'DEVOLUCAO')),
      valor_estornado REAL NOT NULL,
      responsavel_usuario_id INTEGER NOT NULL,
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (venda_id) REFERENCES vendas(id),
      FOREIGN KEY (responsavel_usuario_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS auditoria (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario_id INTEGER,
      acao TEXT NOT NULL,
      entidade TEXT NOT NULL,
      entidade_id INTEGER,
      detalhes TEXT DEFAULT '',
      ip TEXT DEFAULT '',
      criado_em TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );
  `);

  const vCols = db.prepare("PRAGMA table_info(vendedores)").all() as Array<{ name: string }>;
  if (!vCols.some((c) => c.name === 'pode_gerenciar_estoque')) {
    db.exec('ALTER TABLE vendedores ADD COLUMN pode_gerenciar_estoque INTEGER NOT NULL DEFAULT 0');
  }

  const storeName = db.prepare('SELECT valor FROM configuracoes WHERE chave = ?').get('nome_loja');
  if (!storeName) {
    db.prepare('INSERT INTO configuracoes (chave, valor) VALUES (?, ?)').run('nome_loja', 'ElectroTech Comércio de Eletrônicos');
    db.prepare('INSERT INTO configuracoes (chave, valor) VALUES (?, ?)').run('comissao_padrao', '3.00');
  }

  const existingDefaultAdmin = db
    .prepare("SELECT id FROM usuarios WHERE LOWER(usuario) = 'admin'")
    .get() as { id: number } | undefined;
  if (!existingDefaultAdmin) {
    const adminPassword = process.env.DEFAULT_ADMIN_PASSWORD || 'admin';
    const adminHash = hashPassword(adminPassword);
    db.prepare(
      "INSERT INTO usuarios (nome, usuario, senha_hash, papel, ativo) VALUES (?, 'admin', ?, 'ADMIN', 1)"
    ).run('Administrador', adminHash);
  }
}

export function registrarAuditoria(
  usuarioId: number | null,
  acao: string,
  entidade: string,
  entidadeId: number | null,
  detalhes: string,
  ip = ''
) {
  db.prepare(
    'INSERT INTO auditoria (usuario_id, acao, entidade, entidade_id, detalhes, ip) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(usuarioId, acao, entidade, entidadeId, detalhes, ip);
}
