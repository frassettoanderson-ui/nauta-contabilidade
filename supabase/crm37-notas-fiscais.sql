-- 13/11/2026 (usuário): nota fiscal de serviço automática quando o cliente da ATUAN paga (emitida pelo Asaas).
CREATE TABLE IF NOT EXISTS nfse_config (
  id              int PRIMARY KEY DEFAULT 1,
  ativo           boolean NOT NULL DEFAULT false,
  inicio          timestamptz,                 -- só pagamentos a partir daqui viram nota automática
  servico_id      text,                        -- id do serviço municipal no Asaas (quando a prefeitura usa lista)
  servico_codigo  text,                        -- código do serviço (item da lista LC 116 / código municipal)
  servico_nome    text,
  iss             numeric(5,2),                -- alíquota do ISS em %
  descricao       text NOT NULL DEFAULT 'Honorários contábeis referentes a {competencia}.',
  observacoes     text,
  atualizado_em   timestamptz NOT NULL DEFAULT now(),
  atualizado_por  text,
  CONSTRAINT nfse_config_unica CHECK (id = 1)
);
INSERT INTO nfse_config (id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS financeiro_notas (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asaas_payment_id  text NOT NULL UNIQUE,
  lead_id           uuid,
  competencia       date,
  valor             numeric(12,2),
  asaas_invoice_id  text,
  status            text NOT NULL DEFAULT 'PENDENTE', -- PENDENTE | SCHEDULED | SYNCHRONIZED | AUTHORIZED | PROCESSING_CANCELLATION | CANCELED | ERROR | AGUARDANDO_CONFIG
  numero            text,
  pdf_url           text,
  xml_url           text,
  erro              text,
  origem            text,                       -- automatica | manual
  tentativas        int NOT NULL DEFAULT 0,
  criado_em         timestamptz NOT NULL DEFAULT now(),
  atualizado_em     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS financeiro_notas_lead ON financeiro_notas (lead_id);

-- 13/11/2026 (usuário): "preciso que me mostre uma prévia da nota, nesse primeiro momento" — pagamento vira PRÉVIA; só emite com o ok
ALTER TABLE nfse_config ADD COLUMN IF NOT EXISTS aprovar boolean NOT NULL DEFAULT true;

-- 13/11/2026: código NBS do serviço (nota modelo da Vértice: 1.1806.40.00)
ALTER TABLE nfse_config ADD COLUMN IF NOT EXISTS nbs text;
