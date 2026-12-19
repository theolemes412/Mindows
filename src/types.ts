export type PlatformRoute = 'hub' | 'estoque' | 'vendedores' | 'caixa';

export interface AuthUser {
  id: number;
  nome: string;
  usuario: string;
  papel: 'ADMIN' | 'VENDEDOR';
  vendedor_id: number | null;
  percentual_comissao: number | null;
  vendedor_status: string | null;
  pode_gerenciar_estoque: boolean;
}

export interface AdminUser {
  id: number;
  nome: string;
  usuario: string;
  papel: 'ADMIN';
  ativo: number;
  criado_em: string;
}

export interface Categoria {
  id: number;
  nome: string;
  descricao: string;
  criado_em: string;
}

export interface Produto {
  id: number;
  codigo_interno: string;
  nome: string;
  codigo_qr: string;
  categoria_id: number | null;
  categoria_nome?: string;
  fabricante: string;
  descricao: string;
  preco_compra: number;
  preco_venda: number;
  estoque_atual: number;
  estoque_minimo: number;
  status: 'ATIVO' | 'INATIVO';
  criado_em: string;
}

export interface EstoqueMovimentacao {
  id: number;
  produto_id: number;
  produto_nome?: string;
  codigo_qr?: string;
  codigo_interno?: string;
  tipo: string;
  quantidade: number;
  estoque_anterior: number;
  estoque_posterior: number;
  motivo: string;
  referencia_id?: number | null;
  responsavel_nome?: string;
  criado_em: string;
}

export interface Vendedor {
  id: number;
  usuario_id: number;
  usuario: string;
  nome_completo: string;
  cpf: string;
  percentual_comissao: number;
  pode_gerenciar_estoque?: number | boolean;
  status: 'ATIVO' | 'BLOQUEADO';
  ativo?: number;
  criado_em: string;
  total_vendido?: number;
  qtd_vendas?: number;
  comissao_gerada?: number;
  comissao_pendente?: number;
  comissao_paga?: number;
}

export interface Caixa {
  id: number;
  vendedor_id: number;
  vendedor_nome?: string;
  valor_inicial: number;
  status: 'ABERTO' | 'FECHADO';
  aberto_em: string;
  fechado_em?: string | null;
  saldo_esperado_dinheiro?: number | null;
  valor_contado_dinheiro?: number | null;
  diferenca?: number | null;
  justificativa_divergencia?: string;
  total_dinheiro: number;
  total_pix: number;
  total_cartao: number;
  total_outros: number;
  total_entradas: number;
  total_retiradas: number;
  quantidade_vendas: number;
  total_geral_vendido: number;
}

export interface VendaItem {
  id: number;
  venda_id: number;
  produto_id: number;
  nome_produto_snapshot: string;
  codigo_qr_snapshot: string;
  quantidade: number;
  preco_unitario: number;
  desconto_rateado: number;
  total_item: number;
}

export interface Pagamento {
  id: number;
  venda_id: number;
  forma: 'DINHEIRO' | 'PIX' | 'CARTAO' | 'OUTROS';
  valor: number;
  valor_recebido: number;
  troco: number;
  criado_em: string;
}

export interface Venda {
  id: number;
  numero_venda: string;
  caixa_id: number;
  vendedor_id: number;
  vendedor_nome?: string;
  subtotal: number;
  desconto: number;
  acrescimo: number;
  total_liquido: number;
  troco: number;
  status: 'CONCLUIDA' | 'CANCELADA';
  criado_em: string;
  comissao_total?: number;
  comissao_venda?: number;
  formas_pagamento?: string;
}

export interface Comissao {
  id: number;
  venda_id: number;
  venda_item_id: number;
  vendedor_id: number;
  vendedor_nome?: string;
  numero_venda?: string;
  data_venda?: string;
  nome_produto_snapshot?: string;
  quantidade?: number;
  valor_base: number;
  percentual_aplicado: number;
  valor_comissao: number;
  status: 'PENDENTE' | 'PAGA' | 'ESTORNADA';
  pagamento_comissao_id?: number | null;
  criado_em: string;
}

export interface ComissaoPagamento {
  id: number;
  vendedor_id: number;
  vendedor_nome?: string;
  valor_total: number;
  observacao: string;
  responsavel_nome?: string;
  qtd_itens_quitados?: number;
  pago_em: string;
}

export interface ReceiptData {
  loja: string;
  venda: Venda;
  itens: VendaItem[];
  pagamentos: Pagamento[];
  comissoes?: Comissao[];
  cancelamento?: {
    motivo: string;
    tipo: string;
    valor_estornado: number;
    criado_em: string;
  } | null;
}
