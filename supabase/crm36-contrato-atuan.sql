-- 09/11/2026: contrato da Atuan — e-mail do sócio (assina como fiador) e cônjuge (anuência da fiança, CC art. 1.647, III)
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS cli_conjuge_nome text;
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS cli_conjuge_cpf text;
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS cli_conjuge_email text;
ALTER TABLE cliente_socios ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE cliente_socios ADD COLUMN IF NOT EXISTS conjuge_nome text;
ALTER TABLE cliente_socios ADD COLUMN IF NOT EXISTS conjuge_cpf text;
ALTER TABLE cliente_socios ADD COLUMN IF NOT EXISTS conjuge_email text;
