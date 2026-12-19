import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { db, hashPassword, registrarAuditoria, verifyPassword } from './db.ts';

interface AuthUser {
  id: number;
  nome: string;
  usuario: string;
  papel: 'ADMIN' | 'VENDEDOR';
  vendedor_id: number | null;
  percentual_comissao: number | null;
  vendedor_status: string | null;
  pode_gerenciar_estoque: boolean;
}

interface AuthedRequest extends Request {
  user?: AuthUser;
  sessionToken?: string;
}

const SESSION_COOKIE = 'eg_sid';
const SESSION_DAYS = 7;

function setSessionCookie(req: Request, res: Response, token: string) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  if (isHttps) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`
    );
  }
}

function clearSessionCookie(req: Request, res: Response) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  if (isHttps) {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
    );
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function getSessionUser(token: string | undefined): AuthUser | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.nome, u.usuario, u.papel, u.ativo,
              v.id as vendedor_id, v.percentual_comissao, v.status as vendedor_status,
              v.pode_gerenciar_estoque, s.expira_em
       FROM sessoes s
       JOIN usuarios u ON u.id = s.usuario_id
       LEFT JOIN vendedores v ON v.usuario_id = u.id
       WHERE s.token = ?`
    )
    .get(token) as
    | (Omit<AuthUser, 'pode_gerenciar_estoque'> & {
        ativo: number;
        expira_em: string;
        pode_gerenciar_estoque: number | null;
      })
    | undefined;

  if (!row) return null;
  if (new Date(row.expira_em.replace(' ', 'T')).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessoes WHERE token = ?').run(token);
    return null;
  }
  if (!row.ativo) return null;
  if (row.papel === 'VENDEDOR' && row.vendedor_status === 'BLOQUEADO') return null;

  return {
    id: row.id,
    nome: row.nome,
    usuario: row.usuario,
    papel: row.papel,
    vendedor_id: row.vendedor_id ?? null,
    percentual_comissao: row.percentual_comissao ?? null,
    vendedor_status: row.vendedor_status ?? null,
    pode_gerenciar_estoque: row.papel === 'ADMIN' || Boolean(row.pode_gerenciar_estoque),
  };
}

function requireCsrfHeader(req: Request, res: Response, next: NextFunction) {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const xrw = req.headers['x-requested-with'];
    if (xrw !== 'XMLHttpRequest') {
      return res.status(403).json({ error: 'Cabeçalho de segurança ausente.' });
    }
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  const user = getSessionUser(token);
  if (!user) {
    return res.status(401).json({ error: 'Sessão inválida ou expirada. Faça login.' });
  }
  req.user = user;
  req.sessionToken = token;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || req.user.papel !== 'ADMIN') {
    return res.status(403).json({ error: 'Acesso restrito a administradores.' });
  }
  next();
}

function requireEstoqueAccess(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user || (req.user.papel !== 'ADMIN' && !req.user.pode_gerenciar_estoque)) {
    return res.status(403).json({ error: 'Acesso restrito a administradores e equipe autorizada do estoque.' });
  }
  next();
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function getStoreName(): string {
  const row = db.prepare('SELECT valor FROM configuracoes WHERE chave = ?').get('nome_loja') as
    | { valor: string }
    | undefined;
  return row?.valor || 'ElectroTech Comércio de Eletrônicos';
}

export function registerApiRoutes(app: Express) {
  app.use('/api', requireCsrfHeader);

  // ==========================================
  // BOOTSTRAP & AUTH
  // ==========================================
  app.get('/api/auth/bootstrap-status', (_req, res) => {
    const countRow = db
      .prepare("SELECT COUNT(*) as total FROM usuarios WHERE papel = 'ADMIN'")
      .get() as { total: number };
    res.json({
      needsSetup: countRow.total === 0,
      storeName: getStoreName(),
    });
  });

  app.post('/api/auth/bootstrap', (req, res) => {
    const { nome, usuario, senha, nome_loja, incluir_catalogo_inicial } = req.body ?? {};
    const countRow = db
      .prepare("SELECT COUNT(*) as total FROM usuarios WHERE papel = 'ADMIN'")
      .get() as { total: number };

    if (countRow.total > 0) {
      return res.status(409).json({ error: 'O administrador inicial já foi configurado.' });
    }
    if (!nome || !usuario || !senha || String(senha).length < 6) {
      return res
        .status(400)
        .json({ error: 'Informe nome, usuário e uma senha com pelo menos 6 caracteres.' });
    }

    const cleanUser = String(usuario).trim().toLowerCase();
    const cleanName = String(nome).trim();
    const cleanStore = String(nome_loja || 'ElectroTech Comércio de Eletrônicos').trim();

    const tx = db.transaction(() => {
      db.prepare('INSERT OR REPLACE INTO configuracoes (chave, valor) VALUES (?, ?)').run(
        'nome_loja',
        cleanStore
      );

      const adminHash = hashPassword(String(senha));
      const adminRes = db
        .prepare(
          "INSERT INTO usuarios (nome, usuario, senha_hash, papel, ativo) VALUES (?, ?, ?, 'ADMIN', 1)"
        )
        .run(cleanName, cleanUser, adminHash);
      const adminId = Number(adminRes.lastInsertRowid);

      if (incluir_catalogo_inicial) {
        const cats = [
          ['Periféricos', 'Mouses, teclados, headsets e webcams'],
          ['Áudio & Fones', 'Fones Bluetooth, caixas de som e microfones'],
          ['Cabos & Energia', 'Carregadores, fontes, cabos USB-C e HDMI'],
          ['Armazenamento', 'SSDs, pendrives e cartões de memória'],
        ];
        const catIds: number[] = [];
        for (const [cNome, cDesc] of cats) {
          const r = db
            .prepare('INSERT OR IGNORE INTO categorias (nome, descricao) VALUES (?, ?)')
            .run(cNome, cDesc);
          if (r.lastInsertRowid) {
            catIds.push(Number(r.lastInsertRowid));
          } else {
            const existing = db
              .prepare('SELECT id FROM categorias WHERE nome = ?')
              .get(cNome) as { id: number };
            catIds.push(existing.id);
          }
        }

        const sampleProducts = [
          [
            'ELEC-MOUSE-001',
            'Mouse Gamer Logitech G203 RGB',
            'ELEC-MOUSE-001',
            catIds[0],
            'Logitech',
            'Sensor 8000 DPI, 6 botões programáveis, iluminação Lightsync',
            78.0,
            139.9,
            24,
            5,
          ],
          [
            'ELEC-TECLADO-002',
            'Teclado Mecânico Redragon Kumara K552',
            'ELEC-TECLADO-002',
            catIds[0],
            'Redragon',
            'Switch Outemu Blue, ABNT2, iluminação LED vermelha',
            145.0,
            249.9,
            15,
            4,
          ],
          [
            'ELEC-FONE-003',
            'Fone Bluetooth JBL Tune 520BT',
            'ELEC-FONE-003',
            catIds[1],
            'JBL',
            'Bluetooth 5.3, até 57h de bateria, dobrável',
            165.0,
            289.0,
            12,
            3,
          ],
          [
            'ELEC-CARREG-004',
            'Carregador Rápido USB-C 20W Turbo',
            'ELEC-CARREG-004',
            catIds[2],
            'Baseus',
            'Power Delivery 20W bivolt com proteção térmica',
            32.0,
            59.7,
            40,
            10,
          ],
          [
            'ELEC-HDMI-005',
            'Cabo HDMI 2.1 Ultra HD 8K 2 metros',
            'ELEC-HDMI-005',
            catIds[2],
            'Ugreen',
            'Malha trançada, 48Gbps, conectores banhados a ouro',
            26.0,
            49.9,
            30,
            8,
          ],
          [
            'ELEC-SSD-006',
            'SSD Kingston NV2 500GB M.2 NVMe',
            'ELEC-SSD-006',
            catIds[3],
            'Kingston',
            'Leitura até 3500MB/s, formato M.2 2280',
            195.0,
            319.0,
            4,
            5,
          ],
        ];

        for (const p of sampleProducts) {
          const pRes = db
            .prepare(
              `INSERT INTO produtos (
                codigo_interno, nome, codigo_qr, categoria_id, fabricante, descricao,
                preco_compra, preco_venda, estoque_atual, estoque_minimo, status
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ATIVO')`
            )
            .run(...p);
          const pid = Number(pRes.lastInsertRowid);
          db.prepare(
            `INSERT INTO estoque_movimentacoes (
              produto_id, tipo, quantidade, estoque_anterior, estoque_posterior, motivo, responsavel_usuario_id
            ) VALUES (?, 'ENTRADA', ?, 0, ?, 'Carga inicial do catálogo', ?)`
          ).run(pid, p[8], p[8], adminId);
        }
      }

      const token = crypto.randomBytes(32).toString('hex');
      const expires = new Date(Date.now() + SESSION_DAYS * 86400 * 1000)
        .toISOString()
        .slice(0, 19)
        .replace('T', ' ');
      db.prepare('INSERT INTO sessoes (token, usuario_id, expira_em) VALUES (?, ?, ?)').run(
        token,
        adminId,
        expires
      );

      registrarAuditoria(adminId, 'BOOTSTRAP_ADMIN', 'usuarios', adminId, 'Administrador inicial criado', req.ip || '');
      return { token, adminId };
    });

    const result = tx();
    setSessionCookie(req, res, result.token);
    const user = getSessionUser(result.token);
    res.status(201).json({ user, storeName: cleanStore });
  });

  app.post('/api/auth/login', (req, res) => {
    const { usuario, senha, plataforma } = req.body ?? {};
    if (!usuario || !senha) {
      return res.status(400).json({ error: 'Informe usuário e senha.' });
    }
    const cleanUser = String(usuario).trim().toLowerCase();
    const row = db
      .prepare(
        `SELECT u.id, u.nome, u.usuario, u.senha_hash, u.papel, u.ativo,
                v.id as vendedor_id, v.status as vendedor_status,
                v.pode_gerenciar_estoque
         FROM usuarios u
         LEFT JOIN vendedores v ON v.usuario_id = u.id
         WHERE LOWER(u.usuario) = ?`
      )
      .get(cleanUser) as
      | {
          id: number;
          nome: string;
          usuario: string;
          senha_hash: string;
          papel: 'ADMIN' | 'VENDEDOR';
          ativo: number;
          vendedor_id: number | null;
          vendedor_status: string | null;
          pode_gerenciar_estoque: number | null;
        }
      | undefined;

    if (!row || !verifyPassword(String(senha), row.senha_hash)) {
      return res.status(401).json({ error: 'Usuário ou senha inválidos.' });
    }
    if (!row.ativo || (row.papel === 'VENDEDOR' && row.vendedor_status === 'BLOQUEADO')) {
      return res.status(403).json({ error: 'Conta bloqueada ou inativa. Contate o administrador.' });
    }
    if (plataforma === 'estoque' && row.papel !== 'ADMIN' && !row.pode_gerenciar_estoque) {
      return res.status(403).json({ error: 'Seu usuário não tem permissão para gerenciar o estoque. Solicite liberação ao administrador.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + SESSION_DAYS * 86400 * 1000)
      .toISOString()
      .slice(0, 19)
      .replace('T', ' ');
    db.prepare('INSERT INTO sessoes (token, usuario_id, expira_em) VALUES (?, ?, ?)').run(
      token,
      row.id,
      expires
    );

    registrarAuditoria(row.id, 'LOGIN', 'sessoes', row.id, `Login na plataforma ${plataforma || 'geral'}`, req.ip || '');
    setSessionCookie(req, res, token);
    const user = getSessionUser(token);
    res.json({ user, storeName: getStoreName() });
  });

  app.post('/api/auth/logout', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (token) {
      db.prepare('DELETE FROM sessoes WHERE token = ?').run(token);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const cookies = parseCookies(req.headers.cookie);
    const user = getSessionUser(cookies[SESSION_COOKIE]);
    res.json({ user, storeName: getStoreName() });
  });

  // ==========================================
  // CATEGORIAS & PRODUTOS (PLATAFORMA 1: ESTOQUE)
  // ==========================================
  app.get('/api/categorias', requireAuth, (_req, res) => {
    const rows = db.prepare('SELECT * FROM categorias ORDER BY nome ASC').all();
    res.json(rows);
  });

  app.post('/api/categorias', requireAuth, requireEstoqueAccess, (req: AuthedRequest, res) => {
    const { nome, descricao } = req.body ?? {};
    if (!nome || !String(nome).trim()) {
      return res.status(400).json({ error: 'Nome da categoria é obrigatório.' });
    }
    try {
      const result = db
        .prepare('INSERT INTO categorias (nome, descricao) VALUES (?, ?)')
        .run(String(nome).trim(), String(descricao || '').trim());
      registrarAuditoria(req.user!.id, 'CRIAR_CATEGORIA', 'categorias', Number(result.lastInsertRowid), String(nome).trim(), req.ip || '');
      const created = db.prepare('SELECT * FROM categorias WHERE id = ?').get(result.lastInsertRowid);
      res.status(201).json(created);
    } catch (err: any) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({ error: 'Já existe uma categoria com esse nome.' });
      }
      throw err;
    }
  });

  app.get('/api/produtos', requireAuth, (req, res) => {
    const { busca, categoria_id, status, somente_ativos } = req.query;
    let sql = `
      SELECT p.*, c.nome as categoria_nome
      FROM produtos p
      LEFT JOIN categorias c ON c.id = p.categoria_id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (busca) {
      sql += ` AND (p.nome LIKE ? OR p.codigo_qr LIKE ? OR p.codigo_interno LIKE ? OR p.fabricante LIKE ?)`;
      const term = `%${String(busca).trim()}%`;
      params.push(term, term, term, term);
    }
    if (categoria_id) {
      sql += ` AND p.categoria_id = ?`;
      params.push(Number(categoria_id));
    }
    if (status) {
      sql += ` AND p.status = ?`;
      params.push(String(status));
    } else if (somente_ativos === '1') {
      sql += ` AND p.status = 'ATIVO'`;
    }

    sql += ` ORDER BY p.id DESC`;
    const rows = db.prepare(sql).all(...params);
    res.json(rows);
  });

  app.get('/api/produtos/by-qr/:qr', requireAuth, (req, res) => {
    const qr = String(req.params.qr || '').trim();
    if (!qr) return res.status(400).json({ error: 'Código QR inválido.' });
    const row = db
      .prepare(
        `SELECT p.*, c.nome as categoria_nome
         FROM produtos p
         LEFT JOIN categorias c ON c.id = p.categoria_id
         WHERE p.codigo_qr = ?`
      )
      .get(qr);
    if (!row) {
      return res.status(404).json({ error: `Nenhum produto cadastrado para o código QR "${qr}".` });
    }
    res.json(row);
  });

  app.post('/api/produtos', requireAuth, requireEstoqueAccess, (req: AuthedRequest, res) => {
    const {
      nome,
      codigo_qr,
      categoria_id,
      fabricante,
      descricao,
      preco_compra,
      preco_venda,
      estoque_atual,
      estoque_minimo,
    } = req.body ?? {};

    const cleanQr = String(codigo_qr || '').trim();
    const cleanCode = cleanQr;
    const cleanName = String(nome || '').trim();

    if (!cleanName || !cleanQr) {
      return res
        .status(400)
        .json({ error: 'Nome do produto e código QR são obrigatórios.' });
    }

    const buyPrice = Number(preco_compra || 0);
    const sellPrice = Number(preco_venda);
    const initialStock = parseInt(String(estoque_atual ?? 0), 10);
    const minStock = parseInt(String(estoque_minimo ?? 5), 10);

    if (Number.isNaN(sellPrice) || sellPrice <= 0) {
      return res.status(400).json({ error: 'Preço de venda deve ser maior que zero.' });
    }
    if (Number.isNaN(buyPrice) || buyPrice < 0 || initialStock < 0 || minStock < 0) {
      return res.status(400).json({ error: 'Valores numéricos não podem ser negativos.' });
    }

    const dupQr = db.prepare('SELECT id, nome FROM produtos WHERE codigo_qr = ? OR codigo_interno = ?').get(cleanQr, cleanCode) as
      | { id: number; nome: string }
      | undefined;
    if (dupQr) {
      return res
        .status(409)
        .json({ error: `O QR Code "${cleanQr}" já está vinculado ao produto "${dupQr.nome}".` });
    }

    const tx = db.transaction(() => {
      const r = db
        .prepare(
          `INSERT INTO produtos (
            codigo_interno, nome, codigo_qr, categoria_id, fabricante, descricao,
            preco_compra, preco_venda, estoque_atual, estoque_minimo, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ATIVO')`
        )
        .run(
          cleanCode,
          cleanName,
          cleanQr,
          categoria_id ? Number(categoria_id) : null,
          String(fabricante || '').trim(),
          String(descricao || '').trim(),
          round2(buyPrice),
          round2(sellPrice),
          initialStock,
          minStock
        );
      const pid = Number(r.lastInsertRowid);

      if (initialStock > 0) {
        db.prepare(
          `INSERT INTO estoque_movimentacoes (
            produto_id, tipo, quantidade, estoque_anterior, estoque_posterior, motivo, responsavel_usuario_id
          ) VALUES (?, 'ENTRADA', ?, 0, ?, 'Estoque inicial no cadastro', ?)`
        ).run(pid, initialStock, initialStock, req.user!.id);
      }

      registrarAuditoria(
        req.user!.id,
        'CADASTRAR_PRODUTO',
        'produtos',
        pid,
        `${cleanName} (QR: ${cleanQr})`,
        req.ip || ''
      );
      return pid;
    });

    const newId = tx();
    const created = db
      .prepare(
        `SELECT p.*, c.nome as categoria_nome FROM produtos p LEFT JOIN categorias c ON c.id = p.categoria_id WHERE p.id = ?`
      )
      .get(newId);
    res.status(201).json(created);
  });

  app.post('/api/produtos/importar-csv', requireAuth, requireEstoqueAccess, (req: AuthedRequest, res) => {
    const { produtos: rows } = req.body ?? {};
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ error: 'Nenhum produto enviado para importação.' });
    }
    if (rows.length > 1000) {
      return res.status(400).json({ error: 'Limite máximo de 1.000 produtos por importação.' });
    }

    const findCategory = db.prepare('SELECT id FROM categorias WHERE LOWER(nome) = LOWER(?)');
    const insertCategory = db.prepare('INSERT OR IGNORE INTO categorias (nome, descricao) VALUES (?, ?)');
    const findDup = db.prepare('SELECT id, nome FROM produtos WHERE codigo_qr = ? OR codigo_interno = ?');
    const insertProduto = db.prepare(
      `INSERT INTO produtos (
        codigo_interno, nome, codigo_qr, categoria_id, fabricante, descricao,
        preco_compra, preco_venda, estoque_atual, estoque_minimo, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ATIVO')`
    );
    const insertMov = db.prepare(
      `INSERT INTO estoque_movimentacoes (
        produto_id, tipo, quantidade, estoque_anterior, estoque_posterior, motivo, responsavel_usuario_id
      ) VALUES (?, 'ENTRADA', ?, 0, ?, 'Estoque inicial (importação CSV)', ?)`
    );

    const tx = db.transaction(() => {
      let criados = 0;
      const ignorados: Array<{ linha: number; codigo_qr: string; motivo: string }> = [];
      const erros: Array<{ linha: number; codigo_qr: string; motivo: string }> = [];

      rows.forEach((raw: any, index: number) => {
        const linha = Number(raw?.linha) || index + 2;
        const cleanQr = String(raw?.codigo_qr ?? '').trim().slice(0, 120);
        const cleanName = String(raw?.nome ?? '').trim().slice(0, 200);
        const cleanCat = String(raw?.categoria ?? '').trim().slice(0, 100);
        const cleanFab = String(raw?.fabricante ?? '').trim().slice(0, 120);
        const cleanDesc = String(raw?.descricao ?? '').trim().slice(0, 1000);

        const buyPrice = Number(raw?.preco_compra ?? 0);
        const sellPrice = Number(raw?.preco_venda);
        const initialStock = Number(raw?.estoque_atual ?? 0);
        const minStock = Number(raw?.estoque_minimo ?? 5);

        if (!cleanQr || !cleanName) {
          erros.push({ linha, codigo_qr: cleanQr, motivo: 'Código QR e nome são obrigatórios.' });
          return;
        }
        if (!Number.isFinite(sellPrice) || sellPrice <= 0) {
          erros.push({ linha, codigo_qr: cleanQr, motivo: 'Preço de venda deve ser maior que zero.' });
          return;
        }
        if (
          !Number.isFinite(buyPrice) ||
          buyPrice < 0 ||
          !Number.isInteger(initialStock) ||
          initialStock < 0 ||
          !Number.isInteger(minStock) ||
          minStock < 0
        ) {
          erros.push({ linha, codigo_qr: cleanQr, motivo: 'Preços ou quantidades de estoque inválidos.' });
          return;
        }

        const existing = findDup.get(cleanQr, cleanQr) as { id: number; nome: string } | undefined;
        if (existing) {
          ignorados.push({
            linha,
            codigo_qr: cleanQr,
            motivo: `Código já vinculado ao produto "${existing.nome}".`,
          });
          return;
        }

        let categoriaId: number | null = null;
        if (cleanCat) {
          const catRow = findCategory.get(cleanCat) as { id: number } | undefined;
          if (catRow) {
            categoriaId = catRow.id;
          } else {
            const catRes = insertCategory.run(cleanCat, '');
            if (catRes.lastInsertRowid) {
              categoriaId = Number(catRes.lastInsertRowid);
            } else {
              const fallback = findCategory.get(cleanCat) as { id: number } | undefined;
              categoriaId = fallback?.id ?? null;
            }
          }
        }

        const prodRes = insertProduto.run(
          cleanQr,
          cleanName,
          cleanQr,
          categoriaId,
          cleanFab,
          cleanDesc,
          round2(buyPrice),
          round2(sellPrice),
          initialStock,
          minStock
        );
        const pid = Number(prodRes.lastInsertRowid);

        if (initialStock > 0) {
          insertMov.run(pid, initialStock, initialStock, req.user!.id);
        }
        criados++;
      });

      if (criados > 0) {
        registrarAuditoria(
          req.user!.id,
          'IMPORTAR_PRODUTOS_CSV',
          'produtos',
          null,
          `${criados} produto(s) importado(s), ${ignorados.length} ignorado(s), ${erros.length} erro(s)`,
          req.ip || ''
        );
      }

      return { criados, ignorados, erros };
    }).immediate;

    try {
      res.status(201).json(tx());
    } catch (err: any) {
      res.status(400).json({ error: err.message || 'Erro ao importar produtos via CSV.' });
    }
  });

  app.put('/api/produtos/:id', requireAuth, requireEstoqueAccess, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM produtos WHERE id = ?').get(id) as any;
    if (!existing) return res.status(404).json({ error: 'Produto não encontrado.' });

    const {
      nome,
      codigo_qr,
      categoria_id,
      fabricante,
      descricao,
      preco_compra,
      preco_venda,
      estoque_minimo,
    } = req.body ?? {};

    const cleanQr = String(codigo_qr || existing.codigo_qr).trim();
    const cleanCode = cleanQr;
    const cleanName = String(nome || existing.nome).trim();
    const sellPrice = Number(preco_venda);
    const buyPrice = Number(preco_compra ?? 0);
    const minStock = parseInt(String(estoque_minimo ?? existing.estoque_minimo), 10);

    if (!cleanName || !cleanQr || Number.isNaN(sellPrice) || sellPrice <= 0) {
      return res.status(400).json({ error: 'Dados do produto inválidos.' });
    }

    const dupQr = db
      .prepare('SELECT id, nome FROM produtos WHERE (codigo_qr = ? OR codigo_interno = ?) AND id != ?')
      .get(cleanQr, cleanCode, id) as { id: number; nome: string } | undefined;
    if (dupQr) {
      return res
        .status(409)
        .json({ error: `O QR Code "${cleanQr}" já pertence ao produto "${dupQr.nome}".` });
    }

    db.prepare(
      `UPDATE produtos
       SET codigo_interno = ?, nome = ?, codigo_qr = ?, categoria_id = ?, fabricante = ?,
           descricao = ?, preco_compra = ?, preco_venda = ?, estoque_minimo = ?
       WHERE id = ?`
    ).run(
      cleanCode,
      cleanName,
      cleanQr,
      categoria_id ? Number(categoria_id) : null,
      String(fabricante || '').trim(),
      String(descricao || '').trim(),
      round2(buyPrice),
      round2(sellPrice),
      minStock,
      id
    );

    registrarAuditoria(req.user!.id, 'EDITAR_PRODUTO', 'produtos', id, `${cleanName} (QR: ${cleanQr})`, req.ip || '');
    const updated = db
      .prepare(
        `SELECT p.*, c.nome as categoria_nome FROM produtos p LEFT JOIN categorias c ON c.id = p.categoria_id WHERE p.id = ?`
      )
      .get(id);
    res.json(updated);
  });

  app.patch('/api/produtos/:id/status', requireAuth, requireEstoqueAccess, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { status } = req.body ?? {};
    if (!['ATIVO', 'INATIVO'].includes(status)) {
      return res.status(400).json({ error: 'Status inválido.' });
    }
    const existing = db.prepare('SELECT id, nome FROM produtos WHERE id = ?').get(id) as any;
    if (!existing) return res.status(404).json({ error: 'Produto não encontrado.' });

    db.prepare('UPDATE produtos SET status = ? WHERE id = ?').run(status, id);
    registrarAuditoria(req.user!.id, `PRODUTO_${status}`, 'produtos', id, existing.nome, req.ip || '');
    res.json({ id, status });
  });

  app.post('/api/estoque/entrada', requireAuth, requireEstoqueAccess, (req: AuthedRequest, res) => {
    const { produto_id, quantidade, motivo } = req.body ?? {};
    const qty = parseInt(String(quantidade), 10);
    if (!produto_id || Number.isNaN(qty) || qty <= 0) {
      return res.status(400).json({ error: 'Informe um produto e uma quantidade positiva.' });
    }

    const tx = db.transaction(() => {
      const prod = db.prepare('SELECT * FROM produtos WHERE id = ?').get(Number(produto_id)) as any;
      if (!prod) throw new Error('Produto não encontrado.');
      const before = prod.estoque_atual;
      const after = before + qty;

      db.prepare('UPDATE produtos SET estoque_atual = ? WHERE id = ?').run(after, prod.id);
      const mov = db
        .prepare(
          `INSERT INTO estoque_movimentacoes (
            produto_id, tipo, quantidade, estoque_anterior, estoque_posterior, motivo, responsavel_usuario_id
          ) VALUES (?, 'ENTRADA', ?, ?, ?, ?, ?)`
        )
        .run(
          prod.id,
          qty,
          before,
          after,
          String(motivo || 'Entrada de mercadoria via leitor QR').trim(),
          req.user!.id
        );

      registrarAuditoria(
        req.user!.id,
        'ENTRADA_ESTOQUE',
        'produtos',
        prod.id,
        `+${qty} un (${before} -> ${after})`,
        req.ip || ''
      );
      return { id: Number(mov.lastInsertRowid), produto: prod.nome, estoque_anterior: before, estoque_posterior: after };
    }).immediate;

    try {
      const result = tx();
      res.status(201).json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/estoque/saida', requireAuth, requireEstoqueAccess, (req: AuthedRequest, res) => {
    const { produto_id, quantidade, tipo, motivo } = req.body ?? {};
    const qty = parseInt(String(quantidade), 10);
    const allowedTypes = ['SAIDA_AVARIA', 'SAIDA_PERDA', 'SAIDA_AJUSTE', 'SAIDA_DEVOLUCAO', 'SAIDA_OUTROS'];
    if (!produto_id || Number.isNaN(qty) || qty <= 0 || !allowedTypes.includes(tipo)) {
      return res.status(400).json({ error: 'Dados da saída de estoque inválidos.' });
    }
    if (!motivo || !String(motivo).trim()) {
      return res.status(400).json({ error: 'Informe o motivo da saída manual.' });
    }

    const tx = db.transaction(() => {
      const prod = db.prepare('SELECT * FROM produtos WHERE id = ?').get(Number(produto_id)) as any;
      if (!prod) throw new Error('Produto não encontrado.');
      if (prod.estoque_atual < qty) {
        throw new Error(`Estoque insuficiente (${prod.estoque_atual} disponíveis).`);
      }
      const before = prod.estoque_atual;
      const after = before - qty;

      db.prepare('UPDATE produtos SET estoque_atual = ? WHERE id = ?').run(after, prod.id);
      const mov = db
        .prepare(
          `INSERT INTO estoque_movimentacoes (
            produto_id, tipo, quantidade, estoque_anterior, estoque_posterior, motivo, responsavel_usuario_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(prod.id, tipo, qty, before, after, String(motivo).trim(), req.user!.id);

      registrarAuditoria(
        req.user!.id,
        tipo,
        'produtos',
        prod.id,
        `-${qty} un (${before} -> ${after}) - ${String(motivo).trim()}`,
        req.ip || ''
      );
      return { id: Number(mov.lastInsertRowid), produto: prod.nome, estoque_anterior: before, estoque_posterior: after };
    }).immediate;

    try {
      const result = tx();
      res.status(201).json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/estoque/movimentacoes', requireAuth, requireEstoqueAccess, (req, res) => {
    const { produto_id, tipo, data_inicio, data_fim } = req.query;
    let sql = `
      SELECT m.*, p.nome as produto_nome, p.codigo_qr, p.codigo_interno, u.nome as responsavel_nome
      FROM estoque_movimentacoes m
      JOIN produtos p ON p.id = m.produto_id
      LEFT JOIN usuarios u ON u.id = m.responsavel_usuario_id
      WHERE 1=1
    `;
    const params: any[] = [];
    if (produto_id) {
      sql += ` AND m.produto_id = ?`;
      params.push(Number(produto_id));
    }
    if (tipo) {
      sql += ` AND m.tipo = ?`;
      params.push(String(tipo));
    }
    if (data_inicio) {
      sql += ` AND date(m.criado_em) >= date(?)`;
      params.push(String(data_inicio));
    }
    if (data_fim) {
      sql += ` AND date(m.criado_em) <= date(?)`;
      params.push(String(data_fim));
    }
    sql += ` ORDER BY m.id DESC LIMIT 300`;
    res.json(db.prepare(sql).all(...params));
  });

  app.get('/api/estoque/dashboard', requireAuth, requireEstoqueAccess, (_req, res) => {
    const stats = db
      .prepare(
        `SELECT
          COUNT(*) as total_produtos,
          COALESCE(SUM(CASE WHEN status = 'ATIVO' THEN estoque_atual ELSE 0 END), 0) as total_unidades,
          SUM(CASE WHEN status = 'ATIVO' AND estoque_atual > 0 AND estoque_atual <= estoque_minimo THEN 1 ELSE 0 END) as estoque_baixo,
          SUM(CASE WHEN status = 'ATIVO' AND estoque_atual = 0 THEN 1 ELSE 0 END) as sem_estoque,
          COALESCE(SUM(CASE WHEN status = 'ATIVO' THEN estoque_atual * preco_venda ELSE 0 END), 0) as valor_estoque_venda
         FROM produtos`
      )
      .get();

    const ultimasEntradas = db
      .prepare(
        `SELECT m.*, p.nome as produto_nome, p.codigo_qr
         FROM estoque_movimentacoes m
         JOIN produtos p ON p.id = m.produto_id
         WHERE m.tipo IN ('ENTRADA', 'ESTORNO_CANCELAMENTO')
         ORDER BY m.id DESC LIMIT 6`
      )
      .all();

    const ultimasSaidas = db
      .prepare(
        `SELECT m.*, p.nome as produto_nome, p.codigo_qr
         FROM estoque_movimentacoes m
         JOIN produtos p ON p.id = m.produto_id
         WHERE m.tipo LIKE 'SAIDA_%'
         ORDER BY m.id DESC LIMIT 6`
      )
      .all();

    const recentes = db
      .prepare(
        `SELECT m.*, p.nome as produto_nome, p.codigo_qr, u.nome as responsavel_nome
         FROM estoque_movimentacoes m
         JOIN produtos p ON p.id = m.produto_id
         LEFT JOIN usuarios u ON u.id = m.responsavel_usuario_id
         ORDER BY m.id DESC LIMIT 12`
      )
      .all();

    const maisVendidos = db
      .prepare(
        `SELECT p.id, p.nome, p.codigo_qr, p.estoque_atual,
                COALESCE(SUM(vi.quantidade), 0) as total_vendido,
                COALESCE(SUM(vi.total_item), 0) as receita_gerada
         FROM venda_itens vi
         JOIN vendas v ON v.id = vi.venda_id AND v.status = 'CONCLUIDA'
         JOIN produtos p ON p.id = vi.produto_id
         GROUP BY p.id
         ORDER BY total_vendido DESC
         LIMIT 6`
      )
      .all();

    const alertasEstoque = db
      .prepare(
        `SELECT p.*, c.nome as categoria_nome
         FROM produtos p
         LEFT JOIN categorias c ON c.id = p.categoria_id
         WHERE p.status = 'ATIVO' AND p.estoque_atual <= p.estoque_minimo
         ORDER BY p.estoque_atual ASC
         LIMIT 10`
      )
      .all();

    res.json({
      stats,
      ultimasEntradas,
      ultimasSaidas,
      recentes,
      maisVendidos,
      alertasEstoque,
    });
  });

  // ==========================================
  // ADMINISTRADORES
  // ==========================================
  app.get('/api/admins', requireAuth, requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        "SELECT id, nome, usuario, papel, ativo, criado_em FROM usuarios WHERE papel = 'ADMIN' ORDER BY id ASC"
      )
      .all();
    res.json(rows);
  });

  app.post('/api/admins', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { nome, usuario, senha } = req.body ?? {};
    const cleanName = String(nome || '').trim();
    const cleanUser = String(usuario || '').trim().toLowerCase();

    if (!cleanName || !cleanUser || !senha || String(senha).length < 4) {
      return res
        .status(400)
        .json({ error: 'Informe nome, usuário e senha (mín. 4 caracteres).' });
    }

    const dupUser = db.prepare('SELECT id FROM usuarios WHERE LOWER(usuario) = ?').get(cleanUser);
    if (dupUser) {
      return res.status(409).json({ error: 'Nome de usuário já está em uso.' });
    }

    const hash = hashPassword(String(senha));
    const uRes = db
      .prepare("INSERT INTO usuarios (nome, usuario, senha_hash, papel, ativo) VALUES (?, ?, ?, 'ADMIN', 1)")
      .run(cleanName, cleanUser, hash);
    const uid = Number(uRes.lastInsertRowid);

    registrarAuditoria(req.user!.id, 'CADASTRAR_ADMIN', 'usuarios', uid, `${cleanName} (@${cleanUser})`, req.ip || '');
    const created = db
      .prepare('SELECT id, nome, usuario, papel, ativo, criado_em FROM usuarios WHERE id = ?')
      .get(uid);
    res.status(201).json(created);
  });

  app.put('/api/admins/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare("SELECT id, nome, usuario, papel FROM usuarios WHERE id = ? AND papel = 'ADMIN'")
      .get(id) as { id: number; nome: string; usuario: string; papel: string } | undefined;
    if (!existing) return res.status(404).json({ error: 'Administrador não encontrado.' });

    const { nome, usuario, senha } = req.body ?? {};
    const cleanName = String(nome || existing.nome).trim();
    const cleanUser = String(usuario || existing.usuario).trim().toLowerCase();

    if (!cleanName || !cleanUser) {
      return res.status(400).json({ error: 'Nome e usuário são obrigatórios.' });
    }
    if (senha && String(senha).length < 4) {
      return res.status(400).json({ error: 'A nova senha deve ter pelo menos 4 caracteres.' });
    }

    const dupUser = db
      .prepare('SELECT id FROM usuarios WHERE LOWER(usuario) = ? AND id != ?')
      .get(cleanUser, id);
    if (dupUser) return res.status(409).json({ error: 'Nome de usuário já está em uso.' });

    db.transaction(() => {
      db.prepare('UPDATE usuarios SET nome = ?, usuario = ? WHERE id = ?').run(cleanName, cleanUser, id);
      if (senha && String(senha).length >= 4) {
        db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(hashPassword(String(senha)), id);
      }
      registrarAuditoria(req.user!.id, 'EDITAR_ADMIN', 'usuarios', id, `${cleanName} (@${cleanUser})`, req.ip || '');
    })();

    const updated = db
      .prepare('SELECT id, nome, usuario, papel, ativo, criado_em FROM usuarios WHERE id = ?')
      .get(id);
    res.json(updated);
  });

  app.patch('/api/admins/:id/ativo', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { ativo } = req.body ?? {};
    const nextAtivo = ativo ? 1 : 0;

    const existing = db
      .prepare("SELECT id, nome, usuario, ativo FROM usuarios WHERE id = ? AND papel = 'ADMIN'")
      .get(id) as { id: number; nome: string; usuario: string; ativo: number } | undefined;
    if (!existing) return res.status(404).json({ error: 'Administrador não encontrado.' });

    if (req.user!.id === id && nextAtivo === 0) {
      return res.status(400).json({ error: 'Você não pode desativar seu próprio usuário.' });
    }

    if (nextAtivo === 0) {
      const activeCount = db
        .prepare("SELECT COUNT(*) as total FROM usuarios WHERE papel = 'ADMIN' AND ativo = 1")
        .get() as { total: number };
      if (activeCount.total <= 1 && existing.ativo === 1) {
        return res.status(400).json({ error: 'Não é possível desativar o último administrador ativo.' });
      }
    }

    db.transaction(() => {
      db.prepare('UPDATE usuarios SET ativo = ? WHERE id = ?').run(nextAtivo, id);
      if (nextAtivo === 0) {
        db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(id);
      }
      registrarAuditoria(
        req.user!.id,
        nextAtivo ? 'ATIVAR_ADMIN' : 'DESATIVAR_ADMIN',
        'usuarios',
        id,
        `${existing.nome} (@${existing.usuario})`,
        req.ip || ''
      );
    })();

    res.json({ id, ativo: nextAtivo });
  });

  // ==========================================
  // VENDEDORES & COMISSÕES (PLATAFORMA 2)
  // ==========================================
  app.get('/api/vendedores', requireAuth, requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT v.*, u.usuario, u.ativo,
          (SELECT COALESCE(SUM(vd.total_liquido), 0) FROM vendas vd WHERE vd.vendedor_id = v.id AND vd.status = 'CONCLUIDA') as total_vendido,
          (SELECT COUNT(*) FROM vendas vd WHERE vd.vendedor_id = v.id AND vd.status = 'CONCLUIDA') as qtd_vendas,
          (SELECT COALESCE(SUM(c.valor_comissao), 0) FROM comissoes c WHERE c.vendedor_id = v.id AND c.status != 'ESTORNADA') as comissao_gerada,
          (SELECT COALESCE(SUM(c.valor_comissao), 0) FROM comissoes c WHERE c.vendedor_id = v.id AND c.status = 'PENDENTE') as comissao_pendente,
          (SELECT COALESCE(SUM(c.valor_comissao), 0) FROM comissoes c WHERE c.vendedor_id = v.id AND c.status = 'PAGA') as comissao_paga
         FROM vendedores v
         JOIN usuarios u ON u.id = v.usuario_id
         ORDER BY v.id DESC`
      )
      .all();
    res.json(rows);
  });

  app.post('/api/vendedores', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { nome_completo, cpf, usuario, senha, percentual_comissao, pode_gerenciar_estoque } = req.body ?? {};
    const cleanName = String(nome_completo || '').trim();
    const cleanCpf = String(cpf || '').replace(/\D/g, '');
    const cleanUser = String(usuario || '').trim().toLowerCase();
    const pct = Number(percentual_comissao ?? 3.0);
    const canStock = pode_gerenciar_estoque ? 1 : 0;

    if (!cleanName || cleanCpf.length !== 11 || !cleanUser || !senha || String(senha).length < 4) {
      return res
        .status(400)
        .json({ error: 'Informe nome completo, CPF válido (11 dígitos), usuário e senha (mín. 4 caracteres).' });
    }
    if (Number.isNaN(pct) || pct < 0 || pct > 100) {
      return res.status(400).json({ error: 'Percentual de comissão inválido.' });
    }

    const dupUser = db.prepare('SELECT id FROM usuarios WHERE LOWER(usuario) = ?').get(cleanUser);
    if (dupUser) return res.status(409).json({ error: 'Nome de usuário já está em uso.' });

    const dupCpf = db.prepare('SELECT id FROM vendedores WHERE cpf = ?').get(cleanCpf);
    if (dupCpf) return res.status(409).json({ error: 'Já existe um vendedor com esse CPF.' });

    const tx = db.transaction(() => {
      const hash = hashPassword(String(senha));
      const uRes = db
        .prepare(
          "INSERT INTO usuarios (nome, usuario, senha_hash, papel, ativo) VALUES (?, ?, ?, 'VENDEDOR', 1)"
        )
        .run(cleanName, cleanUser, hash);
      const uid = Number(uRes.lastInsertRowid);

      const vRes = db
        .prepare(
          "INSERT INTO vendedores (usuario_id, nome_completo, cpf, percentual_comissao, pode_gerenciar_estoque, status) VALUES (?, ?, ?, ?, ?, 'ATIVO')"
        )
        .run(uid, cleanName, cleanCpf, round2(pct), canStock);
      const vid = Number(vRes.lastInsertRowid);

      registrarAuditoria(
        req.user!.id,
        'CADASTRAR_VENDEDOR',
        'vendedores',
        vid,
        `${cleanName} (${round2(pct)}%${canStock ? ', Estoque liberado' : ''})`,
        req.ip || ''
      );
      return vid;
    });

    const vid = tx();
    const created = db
      .prepare('SELECT v.*, u.usuario FROM vendedores v JOIN usuarios u ON u.id = v.usuario_id WHERE v.id = ?')
      .get(vid);
    res.status(201).json(created);
  });

  app.put('/api/vendedores/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT v.*, u.usuario FROM vendedores v JOIN usuarios u ON u.id = v.usuario_id WHERE v.id = ?')
      .get(id) as any;
    if (!existing) return res.status(404).json({ error: 'Vendedor não encontrado.' });

    const { nome_completo, cpf, usuario, senha, percentual_comissao, pode_gerenciar_estoque } = req.body ?? {};
    const cleanName = String(nome_completo || existing.nome_completo).trim();
    const cleanCpf = String(cpf || existing.cpf).replace(/\D/g, '');
    const cleanUser = String(usuario || existing.usuario).trim().toLowerCase();
    const pct = Number(percentual_comissao ?? existing.percentual_comissao);
    const canStock =
      pode_gerenciar_estoque !== undefined
        ? pode_gerenciar_estoque
          ? 1
          : 0
        : existing.pode_gerenciar_estoque
        ? 1
        : 0;

    if (!cleanName || cleanCpf.length !== 11 || !cleanUser || Number.isNaN(pct) || pct < 0 || pct > 100) {
      return res.status(400).json({ error: 'Dados de vendedor inválidos.' });
    }

    const dupUser = db
      .prepare('SELECT id FROM usuarios WHERE LOWER(usuario) = ? AND id != ?')
      .get(cleanUser, existing.usuario_id);
    if (dupUser) return res.status(409).json({ error: 'Usuário já em uso.' });

    const dupCpf = db
      .prepare('SELECT id FROM vendedores WHERE cpf = ? AND id != ?')
      .get(cleanCpf, id);
    if (dupCpf) return res.status(409).json({ error: 'CPF já em uso.' });

    const tx = db.transaction(() => {
      db.prepare('UPDATE usuarios SET nome = ?, usuario = ? WHERE id = ?').run(
        cleanName,
        cleanUser,
        existing.usuario_id
      );
      if (senha && String(senha).trim().length >= 4) {
        db.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').run(
          hashPassword(String(senha)),
          existing.usuario_id
        );
      }
      db.prepare(
        'UPDATE vendedores SET nome_completo = ?, cpf = ?, percentual_comissao = ?, pode_gerenciar_estoque = ? WHERE id = ?'
      ).run(cleanName, cleanCpf, round2(pct), canStock, id);
      registrarAuditoria(
        req.user!.id,
        'EDITAR_VENDEDOR',
        'vendedores',
        id,
        `${cleanName} (Comissão: ${round2(pct)}%${canStock ? ', Estoque liberado' : ''})`,
        req.ip || ''
      );
    });
    tx();
    res.json({ ok: true });
  });

  app.patch('/api/vendedores/:id/status', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { status } = req.body ?? {};
    if (!['ATIVO', 'BLOQUEADO'].includes(status)) {
      return res.status(400).json({ error: 'Status inválido.' });
    }
    const existing = db.prepare('SELECT * FROM vendedores WHERE id = ?').get(id) as any;
    if (!existing) return res.status(404).json({ error: 'Vendedor não encontrado.' });

    const ativo = status === 'ATIVO' ? 1 : 0;
    db.transaction(() => {
      db.prepare('UPDATE vendedores SET status = ? WHERE id = ?').run(status, id);
      db.prepare('UPDATE usuarios SET ativo = ? WHERE id = ?').run(ativo, existing.usuario_id);
      if (!ativo) {
        db.prepare('DELETE FROM sessoes WHERE usuario_id = ?').run(existing.usuario_id);
      }
      registrarAuditoria(req.user!.id, `VENDEDOR_${status}`, 'vendedores', id, existing.nome_completo, req.ip || '');
    })();
    res.json({ id, status });
  });

  app.get('/api/vendedores/:id/painel', requireAuth, (req: AuthedRequest, res) => {
    const vid = Number(req.params.id);
    if (req.user!.papel !== 'ADMIN' && req.user!.vendedor_id !== vid) {
      return res.status(403).json({ error: 'Você só pode acessar seus próprios dados de vendas e comissões.' });
    }

    const vendedor = db
      .prepare('SELECT v.*, u.usuario FROM vendedores v JOIN usuarios u ON u.id = v.usuario_id WHERE v.id = ?')
      .get(vid) as any;
    if (!vendedor) return res.status(404).json({ error: 'Vendedor não encontrado.' });

    const totalMes = db
      .prepare(
        `SELECT COALESCE(SUM(total_liquido), 0) as total, COUNT(*) as qtd
         FROM vendas
         WHERE vendedor_id = ? AND status = 'CONCLUIDA'
           AND strftime('%Y-%m', criado_em) = strftime('%Y-%m', 'now', 'localtime')`
      )
      .get(vid) as { total: number; qtd: number };

    const totalHistorico = db
      .prepare(
        `SELECT COALESCE(SUM(total_liquido), 0) as total, COUNT(*) as qtd
         FROM vendas
         WHERE vendedor_id = ? AND status = 'CONCLUIDA'`
      )
      .get(vid) as { total: number; qtd: number };

    const qtdProdutos = db
      .prepare(
        `SELECT COALESCE(SUM(vi.quantidade), 0) as total
         FROM venda_itens vi
         JOIN vendas v ON v.id = vi.venda_id
         WHERE v.vendedor_id = ? AND v.status = 'CONCLUIDA'`
      )
      .get(vid) as { total: number };

    const comissoesResumo = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN status != 'ESTORNADA' THEN valor_comissao ELSE 0 END), 0) as acumulada,
          COALESCE(SUM(CASE WHEN status = 'PENDENTE' THEN valor_comissao ELSE 0 END), 0) as pendente,
          COALESCE(SUM(CASE WHEN status = 'PAGA' THEN valor_comissao ELSE 0 END), 0) as paga,
          COALESCE(SUM(CASE WHEN status = 'ESTORNADA' THEN valor_comissao ELSE 0 END), 0) as estornada
         FROM comissoes
         WHERE vendedor_id = ?`
      )
      .get(vid) as any;

    const vendasPorDia = db
      .prepare(
        `SELECT date(criado_em) as dia, COALESCE(SUM(total_liquido), 0) as total_vendas, COUNT(*) as qtd
         FROM vendas
         WHERE vendedor_id = ? AND status = 'CONCLUIDA'
         GROUP BY date(criado_em)
         ORDER BY dia DESC
         LIMIT 14`
      )
      .all(vid)
      .reverse();

    const historicoVendas = db
      .prepare(
        `SELECT v.*,
          (SELECT COALESCE(SUM(c.valor_comissao), 0) FROM comissoes c WHERE c.venda_id = v.id AND c.status != 'ESTORNADA') as comissao_venda
         FROM vendas v
         WHERE v.vendedor_id = ?
         ORDER BY v.id DESC LIMIT 50`
      )
      .all(vid);

    const historicoComissoes = db
      .prepare(
        `SELECT c.*, vd.numero_venda, vd.criado_em as data_venda, vi.nome_produto_snapshot, vi.quantidade
         FROM comissoes c
         JOIN vendas vd ON vd.id = c.venda_id
         JOIN venda_itens vi ON vi.id = c.venda_item_id
         WHERE c.vendedor_id = ?
         ORDER BY c.id DESC LIMIT 100`
      )
      .all(vid);

    const pagamentosRecebidos = db
      .prepare(
        `SELECT cp.*, u.nome as responsavel_nome
         FROM comissao_pagamentos cp
         JOIN usuarios u ON u.id = cp.responsavel_usuario_id
         WHERE cp.vendedor_id = ?
         ORDER BY cp.id DESC`
      )
      .all(vid);

    res.json({
      vendedor,
      resumo: {
        total_mes: totalMes.total,
        qtd_vendas_mes: totalMes.qtd,
        total_historico: totalHistorico.total,
        qtd_vendas: totalHistorico.qtd,
        qtd_produtos_vendidos: qtdProdutos.total,
        comissao_acumulada: comissoesResumo.acumulada,
        comissao_pendente: comissoesResumo.pendente,
        comissao_paga: comissoesResumo.paga,
        comissao_estornada: comissoesResumo.estornada,
      },
      vendasPorDia,
      historicoVendas,
      historicoComissoes,
      pagamentosRecebidos,
    });
  });

  app.get('/api/comissoes', requireAuth, (req: AuthedRequest, res) => {
    const { vendedor_id, status } = req.query;
    let sql = `
      SELECT c.*, v.nome_completo as vendedor_nome, vd.numero_venda, vi.nome_produto_snapshot, vi.quantidade
      FROM comissoes c
      JOIN vendedores v ON v.id = c.vendedor_id
      JOIN vendas vd ON vd.id = c.venda_id
      JOIN venda_itens vi ON vi.id = c.venda_item_id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (req.user!.papel !== 'ADMIN') {
      sql += ` AND c.vendedor_id = ?`;
      params.push(req.user!.vendedor_id);
    } else if (vendedor_id) {
      sql += ` AND c.vendedor_id = ?`;
      params.push(Number(vendedor_id));
    }

    if (status) {
      sql += ` AND c.status = ?`;
      params.push(String(status));
    }

    sql += ` ORDER BY c.id DESC LIMIT 300`;
    res.json(db.prepare(sql).all(...params));
  });

  app.get('/api/comissoes/pagamentos', requireAuth, (req: AuthedRequest, res) => {
    let sql = `
      SELECT cp.*, v.nome_completo as vendedor_nome, u.nome as responsavel_nome,
        (SELECT COUNT(*) FROM comissoes c WHERE c.pagamento_comissao_id = cp.id) as qtd_itens_quitados
      FROM comissao_pagamentos cp
      JOIN vendedores v ON v.id = cp.vendedor_id
      JOIN usuarios u ON u.id = cp.responsavel_usuario_id
      WHERE 1=1
    `;
    const params: any[] = [];
    if (req.user!.papel !== 'ADMIN') {
      sql += ` AND cp.vendedor_id = ?`;
      params.push(req.user!.vendedor_id);
    }
    sql += ` ORDER BY cp.id DESC`;
    res.json(db.prepare(sql).all(...params));
  });

  app.post('/api/comissoes/pagar', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { vendedor_id, comissao_ids, observacao } = req.body ?? {};
    const vid = Number(vendedor_id);
    if (!vid) return res.status(400).json({ error: 'Informe o vendedor para pagamento.' });

    const tx = db.transaction(() => {
      let pending: { id: number; valor_comissao: number }[];
      if (Array.isArray(comissao_ids) && comissao_ids.length > 0) {
        const placeholders = comissao_ids.map(() => '?').join(',');
        pending = db
          .prepare(
            `SELECT id, valor_comissao FROM comissoes WHERE vendedor_id = ? AND status = 'PENDENTE' AND id IN (${placeholders})`
          )
          .all(vid, ...comissao_ids.map(Number)) as any[];
      } else {
        pending = db
          .prepare("SELECT id, valor_comissao FROM comissoes WHERE vendedor_id = ? AND status = 'PENDENTE'")
          .all(vid) as any[];
      }

      if (pending.length === 0) {
        throw new Error('Não há comissões pendentes para quitar para este vendedor.');
      }

      const total = round2(pending.reduce((acc, row) => acc + Number(row.valor_comissao), 0));
      const payRes = db
        .prepare(
          'INSERT INTO comissao_pagamentos (vendedor_id, valor_total, observacao, responsavel_usuario_id) VALUES (?, ?, ?, ?)'
        )
        .run(vid, total, String(observacao || 'Quitação de comissões').trim(), req.user!.id);
      const payId = Number(payRes.lastInsertRowid);

      const upd = db.prepare(
        "UPDATE comissoes SET status = 'PAGA', pagamento_comissao_id = ? WHERE id = ?"
      );
      for (const item of pending) {
        upd.run(payId, item.id);
      }

      registrarAuditoria(
        req.user!.id,
        'PAGAR_COMISSAO',
        'comissao_pagamentos',
        payId,
        `Vendedor #${vid} - R$ ${total.toFixed(2)} (${pending.length} registros)`,
        req.ip || ''
      );

      return { pagamento_id: payId, valor_total: total, quantidade: pending.length };
    }).immediate;

    try {
      const result = tx();
      res.status(201).json(result);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.get('/api/relatorios/geral', requireAuth, requireAdmin, (_req, res) => {
    const faturamento = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN status = 'CONCLUIDA' THEN total_liquido ELSE 0 END), 0) as faturamento_total,
          COUNT(CASE WHEN status = 'CONCLUIDA' THEN 1 END) as vendas_concluidas,
          COUNT(CASE WHEN status = 'CANCELADA' THEN 1 END) as vendas_canceladas
         FROM vendas`
      )
      .get();

    const comissoes = db
      .prepare(
        `SELECT
          COALESCE(SUM(CASE WHEN status != 'ESTORNADA' THEN valor_comissao ELSE 0 END), 0) as total_geradas,
          COALESCE(SUM(CASE WHEN status = 'PENDENTE' THEN valor_comissao ELSE 0 END), 0) as total_pendentes,
          COALESCE(SUM(CASE WHEN status = 'PAGA' THEN valor_comissao ELSE 0 END), 0) as total_pagas
         FROM comissoes`
      )
      .get();

    const formasPagamento = db
      .prepare(
        `SELECT p.forma, COALESCE(SUM(p.valor), 0) as total
         FROM pagamentos p
         JOIN vendas v ON v.id = p.venda_id
         WHERE v.status = 'CONCLUIDA'
         GROUP BY p.forma`
      )
      .all();

    const auditoriaRecente = db
      .prepare(
        `SELECT a.*, u.nome as usuario_nome
         FROM auditoria a
         LEFT JOIN usuarios u ON u.id = a.usuario_id
         ORDER BY a.id DESC LIMIT 40`
      )
      .all();

    res.json({ faturamento, comissoes, formasPagamento, auditoriaRecente });
  });

  // ==========================================
  // CAIXAS & PDV (PLATAFORMA 3)
  // ==========================================
  app.get('/api/caixas/ativo', requireAuth, (req: AuthedRequest, res) => {
    if (!req.user!.vendedor_id) {
      return res.json({ caixa: null, requiresSellerProfile: true });
    }
    const caixa = db
      .prepare(
        `SELECT c.*, v.nome_completo as vendedor_nome
         FROM caixas c
         JOIN vendedores v ON v.id = c.vendedor_id
         WHERE c.vendedor_id = ? AND c.status = 'ABERTO'
         ORDER BY c.id DESC LIMIT 1`
      )
      .get(req.user!.vendedor_id);
    res.json({ caixa: caixa || null, requiresSellerProfile: false });
  });

  app.get('/api/caixas', requireAuth, (req: AuthedRequest, res) => {
    let sql = `
      SELECT c.*, v.nome_completo as vendedor_nome
      FROM caixas c
      JOIN vendedores v ON v.id = c.vendedor_id
      WHERE 1=1
    `;
    const params: any[] = [];
    if (req.user!.papel !== 'ADMIN') {
      sql += ` AND c.vendedor_id = ?`;
      params.push(req.user!.vendedor_id);
    }
    sql += ` ORDER BY c.id DESC LIMIT 100`;
    res.json(db.prepare(sql).all(...params));
  });

  app.get('/api/caixas/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const caixa = db
      .prepare(
        `SELECT c.*, v.nome_completo as vendedor_nome
         FROM caixas c
         JOIN vendedores v ON v.id = c.vendedor_id
         WHERE c.id = ?`
      )
      .get(id) as any;
    if (!caixa) return res.status(404).json({ error: 'Caixa não encontrado.' });

    if (req.user!.papel !== 'ADMIN' && caixa.vendedor_id !== req.user!.vendedor_id) {
      return res.status(403).json({ error: 'Acesso negado a este caixa.' });
    }

    const movimentacoes = db
      .prepare(
        `SELECT m.*, u.nome as usuario_nome
         FROM caixa_movimentacoes m
         LEFT JOIN usuarios u ON u.id = m.usuario_id
         WHERE m.caixa_id = ?
         ORDER BY m.id DESC`
      )
      .all(id);

    const vendas = db
      .prepare('SELECT * FROM vendas WHERE caixa_id = ? ORDER BY id DESC')
      .all(id);

    res.json({ caixa, movimentacoes, vendas });
  });

  app.post('/api/caixas/abrir', requireAuth, (req: AuthedRequest, res) => {
    if (!req.user!.vendedor_id) {
      return res
        .status(403)
        .json({ error: 'Apenas contas de vendedor vinculadas podem abrir um caixa individual.' });
    }
    const valorInicial = Number(req.body?.valor_inicial ?? 0);
    if (Number.isNaN(valorInicial) || valorInicial < 0) {
      return res.status(400).json({ error: 'Valor inicial inválido.' });
    }

    const tx = db.transaction(() => {
      const open = db
        .prepare("SELECT id FROM caixas WHERE vendedor_id = ? AND status = 'ABERTO'")
        .get(req.user!.vendedor_id);
      if (open) {
        throw new Error('Você já possui um caixa aberto. Feche o atual antes de abrir outro.');
      }

      const r = db
        .prepare("INSERT INTO caixas (vendedor_id, valor_inicial, status) VALUES (?, ?, 'ABERTO')")
        .run(req.user!.vendedor_id, round2(valorInicial));
      const caixaId = Number(r.lastInsertRowid);

      db.prepare(
        `INSERT INTO caixa_movimentacoes (caixa_id, tipo, forma_pagamento, valor, descricao, usuario_id)
         VALUES (?, 'ABERTURA', 'DINHEIRO', ?, 'Abertura de caixa', ?)`
      ).run(caixaId, round2(valorInicial), req.user!.id);

      registrarAuditoria(
        req.user!.id,
        'ABRIR_CAIXA',
        'caixas',
        caixaId,
        `Saldo inicial R$ ${round2(valorInicial).toFixed(2)}`,
        req.ip || ''
      );
      return caixaId;
    }).immediate;

    try {
      const caixaId = tx();
      const created = db
        .prepare(
          'SELECT c.*, v.nome_completo as vendedor_nome FROM caixas c JOIN vendedores v ON v.id = c.vendedor_id WHERE c.id = ?'
        )
        .get(caixaId);
      res.status(201).json(created);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/caixas/:id/movimentacao', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { tipo, valor, descricao } = req.body ?? {};
    const amount = Number(valor);

    if (!['ENTRADA_MANUAL', 'RETIRADA'].includes(tipo) || Number.isNaN(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Tipo ou valor de movimentação inválido.' });
    }
    if (!descricao || !String(descricao).trim()) {
      return res.status(400).json({ error: 'Informe uma descrição/motivo.' });
    }

    const tx = db.transaction(() => {
      const caixa = db.prepare('SELECT * FROM caixas WHERE id = ?').get(id) as any;
      if (!caixa) throw new Error('Caixa não encontrado.');
      if (req.user!.papel !== 'ADMIN' && caixa.vendedor_id !== req.user!.vendedor_id) {
        throw new Error('Permissão negada para movimentar este caixa.');
      }
      if (caixa.status !== 'ABERTO') {
        throw new Error('Não é possível movimentar um caixa já fechado.');
      }

      const estornoDinheiro = db
        .prepare(
          "SELECT COALESCE(SUM(valor), 0) as total FROM caixa_movimentacoes WHERE caixa_id = ? AND tipo = 'ESTORNO' AND forma_pagamento = 'DINHEIRO'"
        )
        .get(id) as { total: number };

      const expectedCash = round2(
        caixa.valor_inicial + caixa.total_dinheiro + caixa.total_entradas - caixa.total_retiradas - Math.abs(estornoDinheiro.total)
      );

      if (tipo === 'RETIRADA' && amount > expectedCash) {
        throw new Error(`Saldo em dinheiro insuficiente no caixa (R$ ${expectedCash.toFixed(2)}).`);
      }

      db.prepare(
        `INSERT INTO caixa_movimentacoes (caixa_id, tipo, forma_pagamento, valor, descricao, usuario_id)
         VALUES (?, ?, 'DINHEIRO', ?, ?, ?)`
      ).run(id, tipo, round2(amount), String(descricao).trim(), req.user!.id);

      if (tipo === 'ENTRADA_MANUAL') {
        db.prepare('UPDATE caixas SET total_entradas = total_entradas + ? WHERE id = ?').run(round2(amount), id);
      } else {
        db.prepare('UPDATE caixas SET total_retiradas = total_retiradas + ? WHERE id = ?').run(round2(amount), id);
      }

      registrarAuditoria(
        req.user!.id,
        tipo,
        'caixas',
        id,
        `R$ ${round2(amount).toFixed(2)} - ${String(descricao).trim()}`,
        req.ip || ''
      );
      return db.prepare('SELECT * FROM caixas WHERE id = ?').get(id);
    }).immediate;

    try {
      res.status(201).json(tx());
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/caixas/:id/fechar', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { valor_contado_dinheiro, justificativa_divergencia } = req.body ?? {};
    const counted = Number(valor_contado_dinheiro);

    if (Number.isNaN(counted) || counted < 0) {
      return res.status(400).json({ error: 'Informe o valor contado em dinheiro.' });
    }

    const tx = db.transaction(() => {
      const caixa = db.prepare('SELECT * FROM caixas WHERE id = ?').get(id) as any;
      if (!caixa) throw new Error('Caixa não encontrado.');
      if (req.user!.papel !== 'ADMIN' && caixa.vendedor_id !== req.user!.vendedor_id) {
        throw new Error('Permissão negada para fechar este caixa.');
      }
      if (caixa.status !== 'ABERTO') {
        throw new Error('Este caixa já está fechado.');
      }

      const estornoDinheiro = db
        .prepare(
          "SELECT COALESCE(SUM(valor), 0) as total FROM caixa_movimentacoes WHERE caixa_id = ? AND tipo = 'ESTORNO' AND forma_pagamento = 'DINHEIRO'"
        )
        .get(id) as { total: number };

      const saldoEsperado = round2(
        caixa.valor_inicial +
          caixa.total_dinheiro +
          caixa.total_entradas -
          caixa.total_retiradas -
          Math.abs(estornoDinheiro.total)
      );
      const diferenca = round2(counted - saldoEsperado);

      if (Math.abs(diferenca) >= 0.01 && (!justificativa_divergencia || !String(justificativa_divergencia).trim())) {
        throw new Error(
          `Há divergência de R$ ${diferenca.toFixed(2)} no caixa. Informe a justificativa obrigatória.`
        );
      }

      db.prepare(
        `UPDATE caixas
         SET status = 'FECHADO',
             fechado_em = datetime('now', 'localtime'),
             saldo_esperado_dinheiro = ?,
             valor_contado_dinheiro = ?,
             diferenca = ?,
             justificativa_divergencia = ?
         WHERE id = ?`
      ).run(
        saldoEsperado,
        round2(counted),
        diferenca,
        String(justificativa_divergencia || '').trim(),
        id
      );

      registrarAuditoria(
        req.user!.id,
        'FECHAR_CAIXA',
        'caixas',
        id,
        `Esperado: R$ ${saldoEsperado.toFixed(2)} | Contado: R$ ${round2(counted).toFixed(2)} | Dif: R$ ${diferenca.toFixed(2)}`,
        req.ip || ''
      );

      return db
        .prepare(
          'SELECT c.*, v.nome_completo as vendedor_nome FROM caixas c JOIN vendedores v ON v.id = c.vendedor_id WHERE c.id = ?'
        )
        .get(id);
    }).immediate;

    try {
      res.json(tx());
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // ==========================================
  // VENDAS (PDV)
  // ==========================================
  app.get('/api/vendas', requireAuth, (req: AuthedRequest, res) => {
    const { vendedor_id, status, data_inicio, data_fim } = req.query;
    let sql = `
      SELECT vd.*, v.nome_completo as vendedor_nome,
        (SELECT COALESCE(SUM(c.valor_comissao), 0) FROM comissoes c WHERE c.venda_id = vd.id AND c.status != 'ESTORNADA') as comissao_total,
        (SELECT GROUP_CONCAT(DISTINCT p.forma) FROM pagamentos p WHERE p.venda_id = vd.id) as formas_pagamento
      FROM vendas vd
      JOIN vendedores v ON v.id = vd.vendedor_id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (req.user!.papel !== 'ADMIN') {
      sql += ` AND vd.vendedor_id = ?`;
      params.push(req.user!.vendedor_id);
    } else if (vendedor_id) {
      sql += ` AND vd.vendedor_id = ?`;
      params.push(Number(vendedor_id));
    }

    if (status) {
      sql += ` AND vd.status = ?`;
      params.push(String(status));
    }
    if (data_inicio) {
      sql += ` AND date(vd.criado_em) >= date(?)`;
      params.push(String(data_inicio));
    }
    if (data_fim) {
      sql += ` AND date(vd.criado_em) <= date(?)`;
      params.push(String(data_fim));
    }

    sql += ` ORDER BY vd.id DESC LIMIT 200`;
    res.json(db.prepare(sql).all(...params));
  });

  app.get('/api/vendas/:id', requireAuth, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const venda = db
      .prepare(
        `SELECT vd.*, v.nome_completo as vendedor_nome
         FROM vendas vd
         JOIN vendedores v ON v.id = vd.vendedor_id
         WHERE vd.id = ?`
      )
      .get(id) as any;

    if (!venda) return res.status(404).json({ error: 'Venda não encontrada.' });
    if (req.user!.papel !== 'ADMIN' && venda.vendedor_id !== req.user!.vendedor_id) {
      return res.status(403).json({ error: 'Você só pode consultar suas próprias vendas.' });
    }

    const itens = db.prepare('SELECT * FROM venda_itens WHERE venda_id = ?').all(id);
    const pagamentos = db.prepare('SELECT * FROM pagamentos WHERE venda_id = ?').all(id);
    const comissoes = db.prepare('SELECT * FROM comissoes WHERE venda_id = ?').all(id);
    const cancelamento = db.prepare('SELECT * FROM cancelamentos WHERE venda_id = ?').get(id);

    res.json({
      loja: getStoreName(),
      venda,
      itens,
      pagamentos,
      comissoes,
      cancelamento: cancelamento || null,
    });
  });

  app.post('/api/vendas', requireAuth, (req: AuthedRequest, res) => {
    if (!req.user!.vendedor_id) {
      return res.status(403).json({ error: 'Apenas vendedores com caixa aberto podem registrar vendas.' });
    }

    const { itens, desconto, acrescimo, pagamentos, idempotency_key } = req.body ?? {};
    if (!Array.isArray(itens) || itens.length === 0) {
      return res.status(400).json({ error: 'O carrinho está vazio.' });
    }
    if (!Array.isArray(pagamentos) || pagamentos.length === 0) {
      return res.status(400).json({ error: 'Informe ao menos uma forma de pagamento.' });
    }

    const desc = round2(Math.max(0, Number(desconto || 0)));
    const acres = round2(Math.max(0, Number(acrescimo || 0)));
    const idemKey = idempotency_key ? String(idempotency_key).trim() : null;

    const tx = db.transaction(() => {
      if (idemKey) {
        const existingSale = db
          .prepare('SELECT id FROM vendas WHERE idempotency_key = ?')
          .get(idemKey) as { id: number } | undefined;
        if (existingSale) {
          return { saleId: existingSale.id, deduplicated: true };
        }
      }

      const vendedor = db
        .prepare('SELECT * FROM vendedores WHERE id = ?')
        .get(req.user!.vendedor_id) as any;
      if (!vendedor || vendedor.status !== 'ATIVO') {
        throw new Error('Vendedor inativo ou bloqueado.');
      }

      const caixa = db
        .prepare("SELECT * FROM caixas WHERE vendedor_id = ? AND status = 'ABERTO' ORDER BY id DESC LIMIT 1")
        .get(vendedor.id) as any;
      if (!caixa) {
        throw new Error('Nenhum caixa aberto para este vendedor. Abra o caixa antes de vender.');
      }

      // Consolidate duplicate product IDs if sent separately
      const mergedItems = new Map<number, number>();
      for (const raw of itens) {
        const pid = Number(raw.produto_id);
        const qty = parseInt(String(raw.quantidade), 10);
        if (!pid || Number.isNaN(qty) || qty <= 0) {
          throw new Error('Item do carrinho com quantidade inválida.');
        }
        mergedItems.set(pid, (mergedItems.get(pid) || 0) + qty);
      }

      let subtotal = 0;
      const resolvedItems: Array<{
        produto: any;
        quantidade: number;
        preco_unitario: number;
        bruto: number;
      }> = [];

      for (const [pid, qty] of mergedItems.entries()) {
        const prod = db.prepare('SELECT * FROM produtos WHERE id = ?').get(pid) as any;
        if (!prod) throw new Error(`Produto #${pid} não encontrado.`);
        if (prod.status !== 'ATIVO') throw new Error(`O produto "${prod.nome}" está inativo.`);
        if (prod.estoque_atual < qty) {
          throw new Error(
            `Estoque insuficiente para "${prod.nome}". Disponível: ${prod.estoque_atual}, solicitado: ${qty}.`
          );
        }
        const unit = round2(Number(prod.preco_venda));
        const bruto = round2(unit * qty);
        subtotal = round2(subtotal + bruto);
        resolvedItems.push({ produto: prod, quantidade: qty, preco_unitario: unit, bruto });
      }

      if (desc >= subtotal) {
        throw new Error('O desconto não pode ser maior ou igual ao subtotal dos produtos.');
      }

      const totalLiquido = round2(subtotal - desc + acres);
      if (totalLiquido <= 0) {
        throw new Error('Valor total da venda inválido.');
      }

      // Validate payment lines
      const allowedPay = ['DINHEIRO', 'PIX', 'CARTAO', 'OUTROS'];
      let somaPagamentos = 0;
      let totalTroco = 0;
      let addDinheiro = 0;
      let addPix = 0;
      let addCartao = 0;
      let addOutros = 0;

      const resolvedPayments: Array<{
        forma: 'DINHEIRO' | 'PIX' | 'CARTAO' | 'OUTROS';
        valor: number;
        valor_recebido: number;
        troco: number;
      }> = [];

      for (const p of pagamentos) {
        const forma = String(p.forma || '').toUpperCase() as any;
        const valor = round2(Number(p.valor));
        if (!allowedPay.includes(forma) || Number.isNaN(valor) || valor <= 0) {
          throw new Error('Forma ou valor de pagamento inválido.');
        }
        let recebido = valor;
        let troco = 0;
        if (forma === 'DINHEIRO') {
          recebido = round2(Number(p.valor_recebido ?? valor));
          if (Number.isNaN(recebido) || recebido < valor) {
            throw new Error('Valor recebido em dinheiro é insuficiente.');
          }
          troco = round2(recebido - valor);
          totalTroco = round2(totalTroco + troco);
          addDinheiro = round2(addDinheiro + valor);
        } else if (forma === 'PIX') {
          addPix = round2(addPix + valor);
        } else if (forma === 'CARTAO') {
          addCartao = round2(addCartao + valor);
        } else {
          addOutros = round2(addOutros + valor);
        }

        somaPagamentos = round2(somaPagamentos + valor);
        resolvedPayments.push({ forma, valor, valor_recebido: recebido, troco });
      }

      if (Math.abs(somaPagamentos - totalLiquido) > 0.01) {
        throw new Error(
          `A soma dos pagamentos (R$ ${somaPagamentos.toFixed(2)}) deve igualar o total (R$ ${totalLiquido.toFixed(2)}).`
        );
      }

      const numeroVenda = `VND-${Date.now().toString().slice(-6)}-${crypto.randomInt(100, 999)}`;
      const saleRes = db
        .prepare(
          `INSERT INTO vendas (
            numero_venda, caixa_id, vendedor_id, subtotal, desconto, acrescimo,
            total_liquido, troco, status, idempotency_key
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'CONCLUIDA', ?)`
        )
        .run(numeroVenda, caixa.id, vendedor.id, subtotal, desc, acres, totalLiquido, totalTroco, idemKey);
      const saleId = Number(saleRes.lastInsertRowid);

      const pctComissao = round2(Number(vendedor.percentual_comissao));
      let descontoRestante = desc;

      resolvedItems.forEach((item, index) => {
        const isLast = index === resolvedItems.length - 1;
        const itemDiscount = isLast
          ? round2(descontoRestante)
          : round2((item.bruto / subtotal) * desc);
        descontoRestante = round2(descontoRestante - itemDiscount);

        const netItemValue = round2(item.bruto - itemDiscount);

        const viRes = db
          .prepare(
            `INSERT INTO venda_itens (
              venda_id, produto_id, nome_produto_snapshot, codigo_qr_snapshot,
              quantidade, preco_unitario, desconto_rateado, total_item
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            saleId,
            item.produto.id,
            item.produto.nome,
            item.produto.codigo_qr,
            item.quantidade,
            item.preco_unitario,
            itemDiscount,
            netItemValue
          );
        const vendaItemId = Number(viRes.lastInsertRowid);

        const before = item.produto.estoque_atual;
        const after = before - item.quantidade;
        db.prepare('UPDATE produtos SET estoque_atual = ? WHERE id = ?').run(after, item.produto.id);

        db.prepare(
          `INSERT INTO estoque_movimentacoes (
            produto_id, tipo, quantidade, estoque_anterior, estoque_posterior,
            motivo, referencia_id, responsavel_usuario_id
          ) VALUES (?, 'SAIDA_VENDA', ?, ?, ?, ?, ?, ?)`
        ).run(
          item.produto.id,
          item.quantidade,
          before,
          after,
          `Venda ${numeroVenda}`,
          saleId,
          req.user!.id
        );

        const valorComissao = round2(netItemValue * (pctComissao / 100));
        db.prepare(
          `INSERT INTO comissoes (
            venda_id, venda_item_id, vendedor_id, valor_base, percentual_aplicado, valor_comissao, status
          ) VALUES (?, ?, ?, ?, ?, ?, 'PENDENTE')`
        ).run(saleId, vendaItemId, vendedor.id, netItemValue, pctComissao, valorComissao);
      });

      for (const pay of resolvedPayments) {
        db.prepare(
          'INSERT INTO pagamentos (venda_id, forma, valor, valor_recebido, troco) VALUES (?, ?, ?, ?, ?)'
        ).run(saleId, pay.forma, pay.valor, pay.valor_recebido, pay.troco);

        db.prepare(
          `INSERT INTO caixa_movimentacoes (
            caixa_id, tipo, forma_pagamento, valor, descricao, referencia_id, usuario_id
          ) VALUES (?, 'VENDA', ?, ?, ?, ?, ?)`
        ).run(caixa.id, pay.forma, pay.valor, `Venda ${numeroVenda}`, saleId, req.user!.id);
      }

      db.prepare(
        `UPDATE caixas
         SET total_dinheiro = total_dinheiro + ?,
             total_pix = total_pix + ?,
             total_cartao = total_cartao + ?,
             total_outros = total_outros + ?,
             quantidade_vendas = quantidade_vendas + 1,
             total_geral_vendido = total_geral_vendido + ?
         WHERE id = ?`
      ).run(addDinheiro, addPix, addCartao, addOutros, totalLiquido, caixa.id);

      registrarAuditoria(
        req.user!.id,
        'FINALIZAR_VENDA',
        'vendas',
        saleId,
        `${numeroVenda} - R$ ${totalLiquido.toFixed(2)}`,
        req.ip || ''
      );

      return { saleId, deduplicated: false };
    }).immediate;

    try {
      const { saleId } = tx();
      const venda = db
        .prepare(
          'SELECT vd.*, v.nome_completo as vendedor_nome FROM vendas vd JOIN vendedores v ON v.id = vd.vendedor_id WHERE vd.id = ?'
        )
        .get(saleId);
      const itensRes = db.prepare('SELECT * FROM venda_itens WHERE venda_id = ?').all(saleId);
      const pagamentosRes = db.prepare('SELECT * FROM pagamentos WHERE venda_id = ?').all(saleId);
      const comissoesRes = db.prepare('SELECT * FROM comissoes WHERE venda_id = ?').all(saleId);

      res.status(201).json({
        loja: getStoreName(),
        venda,
        itens: itensRes,
        pagamentos: pagamentosRes,
        comissoes: comissoesRes,
      });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  app.post('/api/vendas/:id/cancelar', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const id = Number(req.params.id);
    const { motivo, tipo } = req.body ?? {};
    const cancelType = tipo === 'DEVOLUCAO' ? 'DEVOLUCAO' : 'CANCELAMENTO';

    if (!motivo || !String(motivo).trim()) {
      return res.status(400).json({ error: 'Informe o motivo do cancelamento/devolução.' });
    }

    const tx = db.transaction(() => {
      const venda = db.prepare('SELECT * FROM vendas WHERE id = ?').get(id) as any;
      if (!venda) throw new Error('Venda não encontrada.');
      if (venda.status === 'CANCELADA') throw new Error('Esta venda já foi cancelada.');

      db.prepare("UPDATE vendas SET status = 'CANCELADA' WHERE id = ?").run(id);
      db.prepare(
        'INSERT INTO cancelamentos (venda_id, motivo, tipo, valor_estornado, responsavel_usuario_id) VALUES (?, ?, ?, ?, ?)'
      ).run(id, String(motivo).trim(), cancelType, venda.total_liquido, req.user!.id);

      const itens = db.prepare('SELECT * FROM venda_itens WHERE venda_id = ?').all(id) as any[];
      for (const item of itens) {
        const prod = db.prepare('SELECT * FROM produtos WHERE id = ?').get(item.produto_id) as any;
        if (prod) {
          const before = prod.estoque_atual;
          const after = before + item.quantidade;
          db.prepare('UPDATE produtos SET estoque_atual = ? WHERE id = ?').run(after, prod.id);
          db.prepare(
            `INSERT INTO estoque_movimentacoes (
              produto_id, tipo, quantidade, estoque_anterior, estoque_posterior,
              motivo, referencia_id, responsavel_usuario_id
            ) VALUES (?, 'ESTORNO_CANCELAMENTO', ?, ?, ?, ?, ?, ?)`
          ).run(
            prod.id,
            item.quantidade,
            before,
            after,
            `${cancelType} da venda ${venda.numero_venda}: ${String(motivo).trim()}`,
            id,
            req.user!.id
          );
        }
      }

      db.prepare("UPDATE comissoes SET status = 'ESTORNADA' WHERE venda_id = ?").run(id);

      const pays = db.prepare('SELECT * FROM pagamentos WHERE venda_id = ?').all(id) as any[];
      let subDin = 0;
      let subPix = 0;
      let subCar = 0;
      let subOut = 0;
      for (const pay of pays) {
        db.prepare(
          `INSERT INTO caixa_movimentacoes (
            caixa_id, tipo, forma_pagamento, valor, descricao, referencia_id, usuario_id
          ) VALUES (?, 'ESTORNO', ?, ?, ?, ?, ?)`
        ).run(
          venda.caixa_id,
          pay.forma,
          -round2(pay.valor),
          `${cancelType} ${venda.numero_venda}`,
          id,
          req.user!.id
        );
        if (pay.forma === 'DINHEIRO') subDin = round2(subDin + pay.valor);
        else if (pay.forma === 'PIX') subPix = round2(subPix + pay.valor);
        else if (pay.forma === 'CARTAO') subCar = round2(subCar + pay.valor);
        else subOut = round2(subOut + pay.valor);
      }

      db.prepare(
        `UPDATE caixas
         SET total_dinheiro = MAX(0, total_dinheiro - ?),
             total_pix = MAX(0, total_pix - ?),
             total_cartao = MAX(0, total_cartao - ?),
             total_outros = MAX(0, total_outros - ?),
             quantidade_vendas = MAX(0, quantidade_vendas - 1),
             total_geral_vendido = MAX(0, total_geral_vendido - ?)
         WHERE id = ?`
      ).run(subDin, subPix, subCar, subOut, venda.total_liquido, venda.caixa_id);

      registrarAuditoria(
        req.user!.id,
        cancelType,
        'vendas',
        id,
        `${venda.numero_venda} - R$ ${Number(venda.total_liquido).toFixed(2)} - ${String(motivo).trim()}`,
        req.ip || ''
      );

      return { ok: true, numero_venda: venda.numero_venda };
    }).immediate;

    try {
      res.json(tx());
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

}
