-- 11/12/2026 (usuário): Financeiro › Notas Fiscais — emissor de NFS-e da Atuan e da Nauta pelo motor fiscal
-- da HolyTech (emissor-fiscal, Padrão Nacional). Separado de financeiro_notas (notas automáticas do Asaas).
CREATE TABLE IF NOT EXISTS notas_servico (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id      uuid NOT NULL,
  emitente_cnpj   text NOT NULL,
  cliente_id      uuid,
  tomador_doc     text,
  tomador_nome    text NOT NULL,
  tomador_email   text,
  valor           numeric(12,2) NOT NULL,
  descricao       text NOT NULL,
  codigo_servico  text NOT NULL,             -- cTribNac (ex.: 170202)
  nbs             text,
  competencia     date,
  status          text NOT NULL DEFAULT 'PROCESSANDO', -- PROCESSANDO | AUTORIZADA | REJEITADA | SEM_RESPOSTA | CANCELADA
  numero          text,                       -- número da NFS-e (ADN)
  numero_dps      text,
  chave           text,
  motivo          text,
  ambiente        int,
  tentativas      int NOT NULL DEFAULT 0,
  criado_por      text,
  criado_em       timestamptz NOT NULL DEFAULT now(),
  emitida_em      timestamptz,
  cancelada_em    timestamptz,
  cancelada_por   text,
  cancel_motivo   text
);
CREATE INDEX IF NOT EXISTS notas_servico_empresa ON notas_servico (empresa_id, criado_em DESC);
