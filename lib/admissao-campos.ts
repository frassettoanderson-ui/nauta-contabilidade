// 03/12/2026 (usuário: "pegue essa ficha [FORMULÁRIO DE ADMISSÃO.docx] e crie um botão que, quando eu clico, manda esse
// formulário para o cliente preencher. Faça com a cara da Nauta"): campos da Ficha Admissional.
// Sem import de servidor — usado pela página pública e pela tela de Links de cadastro.

export const NEC_ADMISSAO = 'FICHA ADMISSIONAL'

export type CampoAdm = { k: string; label: string; tipo?: 'texto' | 'data' | 'cpf' | 'cep' | 'dinheiro' | 'uf' | 'select' | 'simnao' | 'fone'; opcoes?: string[]; obrig?: boolean; largo?: boolean }

export const ESTADO_CIVIL = ['Solteiro(a)', 'Casado(a)', 'União estável', 'Divorciado(a)', 'Separado(a)', 'Viúvo(a)']
export const ESCOLARIDADE = ['Fundamental incompleto', 'Fundamental completo', 'Médio incompleto', 'Médio completo',
  'Superior incompleto', 'Superior completo', 'Pós-graduação', 'Mestrado', 'Doutorado']
export const RACA_COR = ['Branca', 'Preta', 'Parda', 'Amarela', 'Indígena', 'Não informado']

export const ADM_EMPRESA: CampoAdm[] = [
  { k: 'adm_empresa', label: 'Empresa (empregador)', obrig: true, largo: true },
]

export const ADM_FUNCIONARIO: CampoAdm[] = [
  { k: 'adm_nome', label: 'Nome completo', obrig: true, largo: true },
  { k: 'adm_nascimento', label: 'Data de nascimento', tipo: 'data', obrig: true },
  { k: 'adm_local_nasc', label: 'Local de nascimento (cidade/UF)', obrig: true },
  { k: 'adm_cpf', label: 'CPF', tipo: 'cpf', obrig: true },
  { k: 'adm_estado_civil', label: 'Estado civil', tipo: 'select', opcoes: ESTADO_CIVIL, obrig: true },
  { k: 'adm_cep', label: 'CEP', tipo: 'cep', obrig: true },
  { k: 'adm_endereco', label: 'Endereço (rua e número)', obrig: true },
  { k: 'adm_bairro', label: 'Bairro', obrig: true },
  { k: 'adm_cidade', label: 'Cidade', obrig: true },
  { k: 'adm_uf', label: 'UF', tipo: 'uf', obrig: true },
  { k: 'adm_escolaridade', label: 'Escolaridade', tipo: 'select', opcoes: ESCOLARIDADE, obrig: true },
  { k: 'adm_mae', label: 'Nome da mãe', obrig: true },
  { k: 'adm_pai', label: 'Nome do pai' },
  { k: 'adm_raca_cor', label: 'Raça e cor', tipo: 'select', opcoes: RACA_COR, obrig: true },
]

export const ADM_PERGUNTAS: CampoAdm[] = [
  { k: 'adm_outro_emprego', label: 'Possui contrato de trabalho em outra empresa?', tipo: 'simnao', obrig: true },
  { k: 'adm_vale_transporte', label: 'Utiliza vale-transporte?', tipo: 'simnao', obrig: true },
  { k: 'adm_sindicalizado', label: 'Deseja ser sindicalizado?', tipo: 'simnao', obrig: true },
  { k: 'adm_primeiro_emprego', label: 'É o 1º emprego?', tipo: 'simnao', obrig: true },
  { k: 'adm_atestado', label: 'Fez o atestado admissional (ASO)? É obrigatório.', tipo: 'simnao', obrig: true },
]

export const ADM_RESERVADO: CampoAdm[] = [
  { k: 'adm_data_admissao', label: 'Data de admissão', tipo: 'data', obrig: true },
  { k: 'adm_cargo', label: 'Cargo', obrig: true },
  { k: 'adm_salario', label: 'Salário (R$)', tipo: 'dinheiro', obrig: true },
  { k: 'adm_jornada', label: 'Jornada de trabalho (ex.: seg a sex, 8h às 17h)', obrig: true, largo: true },
  { k: 'adm_experiencia', label: 'Prazo de experiência (ex.: 45 + 45 dias)', obrig: true, largo: true },
]

export const ADM_FILHO: CampoAdm[] = [
  { k: 'nome', label: 'Nome do filho(a)', obrig: true, largo: true },
  { k: 'cpf', label: 'CPF', tipo: 'cpf' },
  { k: 'nascimento', label: 'Data de nascimento', tipo: 'data', obrig: true },
  { k: 'local', label: 'Local de nascimento' },
]

// 03/12/2026 (usuário): "nós mandamos para o empregador, ele manda para o funcionário, que preenche e devolve; o empregador
// preenche a parte dele" + "só o empregador assina" (Autentique, código por SMS no celular).
export const ADM_RESP: CampoAdm[] = [
  { k: 'adm_resp_nome', label: 'Nome de quem assina pela empresa', obrig: true, largo: true },
  { k: 'adm_resp_cpf', label: 'CPF de quem assina', tipo: 'cpf', obrig: true },
  { k: 'adm_resp_celular', label: 'Celular (recebe o código da assinatura por SMS)', tipo: 'fone', obrig: true },
]
export const ADM_ETAPA1 = [...ADM_FUNCIONARIO, ...ADM_PERGUNTAS]           // funcionário
// 03/12/2026 (2): dois links (funcionário e empregador), sem Autentique — o empregador não assina; ADM_RESP fica sem uso
export const ADM_ETAPA2 = [...ADM_EMPRESA, ...ADM_RESERVADO]  // empregador
export const ADM_TODOS = [...ADM_EMPRESA, ...ADM_FUNCIONARIO, ...ADM_PERGUNTAS, ...ADM_RESERVADO]
export const MAX_FILHOS = 6
