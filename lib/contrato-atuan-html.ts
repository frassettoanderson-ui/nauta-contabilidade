// Contrato de prestação de serviços da ATUAN (09/11/2026, pedido do usuário: "crie um novo contrato para a Atuan,
// mantendo o que for válido e fazendo as correções"). Mesma base do contrato da Nauta (contrato-html.ts), com:
// contratante sempre identificada (empresa com CNPJ ou pessoa física), fiança assinada pelos próprios sócios com
// anuência do cônjuge, título executivo pela assinatura eletrônica (CPC 784 §4º), cobrança reforçada (honorários de
// advogado, vencimento antecipado, suspensão por qualquer parcela, reajuste automático), cessão de crédito e
// notificações por e-mail/WhatsApp. RASCUNHO para revisão jurídica.
import { tipoFromInteresse, OBJETO, usaEmpresa, usaAbertura, TIPO_LABEL } from './contratos'
import { CONTRATADAS, type Contratada } from './contratada'
import { CONTRATO_CSS, ANEXO_1, type ContratoLogos } from './contrato-html'

type Obj = Record<string, any>

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const val = (v: unknown) => { const s = String(v ?? '').trim(); return s || '—' }
const tem = (v: unknown) => String(v ?? '').trim() !== ''
const brl = (v: unknown) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nl2br = (v: unknown) => esc(v).replace(/\r?\n/g, '<br/>')
const dataExtenso = () => {
  const d = new Date()
  const meses = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
  return `Imbituba/SC, ${d.getDate()} de ${meses[d.getMonth()]} de ${d.getFullYear()}`
}
const linha = (label: string, value: unknown) => `<tr><th>${label}</th><td>${esc(val(value))}</td></tr>`

export interface Fiador { nome: string; cpf: string; rg: string; estadoCivil: string; email: string; conjugeNome: string; conjugeCpf: string; conjugeEmail: string }

// Casado(a) precisa da anuência do cônjuge para a fiança valer (CC art. 1.647, III; Súmula 332 do STJ).
// União estável não exige (STJ, REsp 1.299.866).
export const precisaConjuge = (estadoCivil: string) => /casad/i.test(estadoCivil || '')

/** Fiadores = sócios do cadastro; sem sócios, o próprio responsável (cli_*) é o fiador. */
export function fiadoresDoCliente(cliente: Obj): Fiador[] {
  const socios: Obj[] = (cliente.socios || []).filter((s: Obj) => s && (tem(s.nome_completo) || tem(s.cpf)))
  const base = socios.length ? socios.map((s, i) => ({
    nome: s.nome_completo, cpf: s.cpf, rg: s.rg, estadoCivil: s.estado_civil,
    // sócio 1 costuma ser o próprio responsável: usa os dados dele quando a linha do sócio não tem
    email: s.email || (i === 0 ? cliente.cli_email : ''),
    conjugeNome: s.conjuge_nome || (i === 0 ? cliente.cli_conjuge_nome : ''),
    conjugeCpf: s.conjuge_cpf || (i === 0 ? cliente.cli_conjuge_cpf : ''),
    conjugeEmail: s.conjuge_email || (i === 0 ? cliente.cli_conjuge_email : ''),
  })) : [{
    nome: cliente.cli_nome_completo, cpf: cliente.cli_cpf, rg: cliente.cli_rg, estadoCivil: cliente.cli_estado_civil, email: cliente.cli_email,
    conjugeNome: cliente.cli_conjuge_nome, conjugeCpf: cliente.cli_conjuge_cpf, conjugeEmail: cliente.cli_conjuge_email,
  }]
  return base.map((f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, String(v ?? '').trim()])) as unknown as Fiador)
}

/** O que falta no cadastro para gerar o contrato da Atuan (vazio = pode gerar). */
export function pendenciasContratoAtuan(cliente: Obj, lead: Obj): string[] {
  const tipo = tipoFromInteresse(lead?.interesse) || 3
  const out: string[] = []
  if (usaEmpresa(tipo)) {
    if (!tem(cliente.emp_nome)) out.push('razão social da empresa')
    if (String(cliente.emp_cnpj ?? '').replace(/\D/g, '').length !== 14) out.push('CNPJ da empresa')
  }
  fiadoresDoCliente(cliente).forEach((f, i) => {
    const quem = f.nome || `sócio ${i + 1}`
    if (!f.estadoCivil) out.push(`estado civil de ${quem}`)
    if (i > 0 && !f.email) out.push(`e-mail de ${quem} (assina como fiador)`)
    if (precisaConjuge(f.estadoCivil) && (!f.conjugeNome || !f.conjugeCpf || !f.conjugeEmail)) out.push(`nome, CPF e e-mail do cônjuge de ${quem} (assina a anuência da fiança)`)
  })
  return out
}

export function buildContratoAtuanHtml(cliente: Obj, lead: Obj, logos: ContratoLogos = {}, k: Contratada = CONTRATADAS.atuan): string {
  const tipo = tipoFromInteresse(lead?.interesse) || 3
  const foroComarca = 'Imbituba/SC'
  const comEmpresa = usaEmpresa(tipo)
  const comAbertura = usaAbertura(tipo) && Number(lead?.valor_abertura) > 0
  const aberturaGratis = tipo === 1 && !(Number(lead?.valor_abertura) > 0)
  const fiadores = fiadoresDoCliente(cliente)
  const diaVenc = lead?.honorario_vencimento ? Number(String(lead.honorario_vencimento).slice(8, 10)) || 10 : 10

  const nomeContratante = comEmpresa ? esc(val(cliente.emp_nome)) : esc(val(cliente.cli_nome_completo))

  const blocoContratante = comEmpresa
    ? `${linha('Razão Social', cliente.emp_nome)}
       ${linha('CNPJ', cliente.emp_cnpj)}
       ${linha('Endereço', cliente.emp_endereco)}
       ${linha('Bairro', cliente.emp_bairro)}
       ${linha('Cidade / Estado', cliente.emp_cidade_estado)}
       ${linha('CEP', cliente.emp_cep)}
       ${linha('E-mail', cliente.emp_email || cliente.cli_email)}
       ${linha('Telefone / WhatsApp', cliente.emp_telefone || lead?.whatsapp)}
       ${linha('Representante legal', cliente.cli_nome_completo)}
       ${linha('CPF do representante', cliente.cli_cpf)}`
    : `${linha('Nome completo', cliente.cli_nome_completo)}
       ${linha('CPF', cliente.cli_cpf)}
       ${linha('RG', cliente.cli_rg)}
       ${linha('Estado civil', cliente.cli_estado_civil)}
       ${linha('Endereço', cliente.cli_endereco)}
       ${linha('Bairro', cliente.cli_bairro)}
       ${linha('Cidade / Estado', cliente.cli_cidade_estado)}
       ${linha('CEP', cliente.cli_cep)}
       ${linha('E-mail', cliente.cli_email)}
       ${linha('Telefone / WhatsApp', lead?.whatsapp)}`

  const blocoFiadores = comEmpresa ? fiadores.map((f, i) => `
    <table class="dados">
      ${linha(`Fiador ${i + 1}`, f.nome)}
      ${linha('CPF / RG', `${val(f.cpf)} / ${val(f.rg)}`)}
      ${linha('Estado civil', f.estadoCivil)}
      ${precisaConjuge(f.estadoCivil) ? linha('Cônjuge anuente (nome / CPF)', `${val(f.conjugeNome)} / ${val(f.conjugeCpf)}`) : ''}
    </table>`).join('') : ''

  const aberturaLinha = comAbertura
    ? `<p><b>5.2.</b> Pela ${tipo === 1 ? 'constituição/abertura da empresa' : 'execução dos serviços iniciais de implantação'}, a CONTRATANTE pagará à CONTRATADA o valor único de <b>R$ ${brl(lead?.valor_abertura)}</b>, devido no ato da contratação.</p>`
    : ''

  const fidelidadeClausula = aberturaGratis
    ? `<p><b>7.7.</b> <b>Fidelidade – Abertura Gratuita.</b> Tendo a CONTRATANTE se beneficiado da oferta de <b>abertura gratuita</b> da empresa, compromete-se a manter a prestação dos serviços contábeis por prazo mínimo de <b>6 (seis) meses</b>, contados do início da vigência deste contrato. Caso a CONTRATANTE promova a rescisão, ou dê causa a ela, antes de completado esse período, será devida multa de fidelidade equivalente a <b>1 (um) salário mínimo nacional vigente</b>, proporcional aos meses restantes, à razão de 1/6 (um sexto) do salário mínimo por mês ou fração faltante, sem prejuízo dos honorários vencidos.</p>
      <p><b>7.7.1.</b> Não incidirá a multa de fidelidade quando a saída decorrer do <b>encerramento (baixa) da empresa</b>, desde que a baixa seja integralmente realizada por esta CONTRATADA e os honorários estejam quitados.</p>`
    : ''

  // Contrato de abertura: a empresa constituída passa a responder junto com a pessoa física que contratou
  const sucessaoAbertura = tipo === 1
    ? `<p><b>1.1.</b> Constituída a empresa, esta passa a figurar também como CONTRATANTE, respondendo <b>solidariamente</b> com a pessoa física signatária por todas as obrigações deste contrato, inclusive as vencidas antes do registro, independentemente de aditivo.</p>`
    : ''

  const obsNeg = String(lead?.negociacao_obs ?? '').trim()
  const blocoObs = obsNeg
    ? `<div class="obs-box"><div class="obs-titulo">Condições Especiais Negociadas</div><p>${nl2br(obsNeg)}</p></div>`
    : ''

  const assFiadores = comEmpresa ? fiadores.map((f) => `
      <td class="sig">
        <div class="sig-line"></div>
        <div class="sig-name">${esc(val(f.nome))}</div>
        <div class="sig-role">CPF: ${esc(val(f.cpf))} — FIADOR e principal pagador, em nome próprio</div>
      </td>`) : []
  const assConjuges = (comEmpresa ? fiadores : []).filter((f) => precisaConjuge(f.estadoCivil)).map((f) => `
      <td class="sig">
        <div class="sig-line"></div>
        <div class="sig-name">${esc(val(f.conjugeNome))}</div>
        <div class="sig-role">CPF: ${esc(val(f.conjugeCpf))} — CÔNJUGE ANUENTE da fiança de ${esc(val(f.nome))}</div>
      </td>`)
  const celulas = [...assFiadores, ...assConjuges]
  const linhasAss: string[] = []
  for (let i = 0; i < celulas.length; i += 2) linhasAss.push(`<tr>${celulas[i]}${celulas[i + 1] ?? '<td class="sig"></td>'}</tr>`)
  const tabelaFiadores = linhasAss.length ? `<table class="sigs">${linhasAss.join('')}</table>` : ''

  const Cl = (n: number, titulo: string, corpo: string) => `<h2><span class="cl-num">CLÁUSULA ${n}</span> ${titulo}</h2>${corpo}`

  const masthead = logos.header && k.usaLogo
    ? `<table class="mast"><tr>
         <td class="mast-logo"><img src="${logos.header}" alt="${k.razao}"/></td>
         <td class="mast-info">${k.marcaSub}<br/>CNPJ ${k.cnpj}<br/>${k.cidade}${k.site ? ` · ${k.site}` : ''}</td>
       </tr></table>`
    : `<div class="brand">${k.marca}</div>
       <div class="brand-sub">${k.marcaSub} · ${k.cidade} · CNPJ ${k.cnpj}</div>`
  const marcaDagua = logos.marca && k.usaLogo ? `<div class="marca-dagua"><img src="${logos.marca}" alt=""/></div>` : ''

  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"/>
<style>
${CONTRATO_CSS}</style></head>
<body>
  ${marcaDagua}
  <div class="conteudo">
    <div class="masthead">${masthead}</div>

    <div class="doc-title">
      <h1>CONTRATO DE PRESTAÇÃO DE SERVIÇOS CONTÁBEIS</h1>
      <div class="doc-badge">${TIPO_LABEL[tipo]}</div>
    </div>

    <div class="parte-titulo">Contratante</div>
    <table class="dados">${blocoContratante}</table>

    <div class="parte-titulo">Contratada</div>
    <table class="dados">
      ${linha('Razão Social', k.razao)}
      ${linha('CNPJ', k.cnpj)}
      ${linha('Endereço', k.endereco)}
      ${k.responsavel ? linha('Responsável Técnico', k.responsavel) : ''}
    </table>

    ${comEmpresa ? `<div class="parte-titulo">Fiadores (sócios)</div>${blocoFiadores}` : ''}

    <p class="preambulo">Pelo presente instrumento particular, as partes acima qualificadas, doravante denominadas CONTRATADA e CONTRATANTE${comEmpresa ? ', com a intervenção dos FIADORES e, quando casados, de seus cônjuges anuentes' : ''}, ajustam a prestação de serviços profissionais de contabilidade, segundo as cláusulas e condições adiante.</p>

    ${Cl(1, '– DO OBJETO', `<p>${OBJETO[tipo]}</p>${sucessaoAbertura}`)}

    ${Cl(2, '– DAS OBRIGAÇÕES DA CONTRATANTE', `
      <p><b>2.1.</b> A CONTRATANTE se obriga a remeter à CONTRATADA, pelos canais digitais indicados por esta (com registro de data e remetente), todos os arquivos e documentos necessários ao desempenho dos serviços, entre os quais:</p>
      <ul>
        <li>Boletim de caixa e documentos nele constantes;</li>
        <li>Extratos de todas as contas bancárias, inclusive aplicações, e documentos relativos aos lançamentos (depósitos, cópias de cheques, borderôs, descontos, contratos de crédito, avisos de crédito/débito);</li>
        <li>Notas Fiscais de compras (entradas), vendas (saídas) e de serviços prestados e tomados, bem como eventual comunicação de cancelamento;</li>
        <li>Controle de frequência dos empregados e comunicação de férias, admissão, rescisão ou correções salariais.</li>
      </ul>
      <p><b>2.1.1.</b> Fica a CONTRATADA isenta de responsabilidade ou penalidades decorrentes da falta ou atraso na escrituração em razão de informações, documentos ou arquivos não enviados ou enviados em desconformidade, ou da inobservância das orientações prestadas, sendo tais ônus suportados exclusivamente pela CONTRATANTE.</p>
      <p><b>2.1.2.</b> Todas as solicitações, informações e documentos deverão ser enviados dentro do horário de expediente da CONTRATADA, de segunda a sexta-feira, mesmo quando enviados pelas plataformas digitais.</p>
      <p><b>2.2.</b> O recolhimento de impostos e encargos referentes à movimentação econômica da CONTRATANTE é de sua exclusiva responsabilidade, arcando com eventuais multas e juros por atraso ou falta de pagamento. A CONTRATADA não assume a responsabilidade pelo recolhimento de qualquer tributo da CONTRATANTE.</p>
      <p><b>2.3.</b> A CONTRATANTE declara ciência da Lei nº 9.613/98 e das normas do Conselho Federal de Contabilidade sobre prevenção à lavagem de dinheiro, estando ciente de que as Organizações Contábeis têm a obrigação legal de comunicar operações ao COAF, e autoriza a CONTRATADA a repassar informações aos órgãos fiscalizadores quando legalmente solicitada.</p>
      <p><b>2.4.</b> A CONTRATANTE se obriga a cumprir as orientações da CONTRATADA (normas trabalhistas, previdenciárias e fiscais), eximindo-se esta das consequências da sua inobservância.</p>
      <p><b>2.5.</b> A CONTRATANTE obriga-se a assinar, sempre que necessário, a Carta de Responsabilidade da Administração, ficando vinculada à sua entrega a assinatura das demonstrações contábeis, e declara ser de sua responsabilidade a adequação dos controles internos e a idoneidade dos documentos encaminhados.</p>
      <p><b>2.5.1.</b> A CONTRATANTE declara que não realizará operação que possa ser considerada ilegal e que não tem conhecimento de fatos, fraudes ou violações de leis e regulamentos que possam ter efeito relevante nas demonstrações contábeis ou afetar a continuidade das operações da empresa.</p>
      <p><b>2.6.</b> A CONTRATANTE deverá manter atualizados os programas de medicina e segurança do trabalho inerentes à sua atividade (PGR, PCMSO, PPP, CIPA e outros).</p>
      <p><b>2.7.</b> A CONTRATANTE indicará seus colaboradores autorizados às tratativas junto à CONTRATADA, não sendo repassadas informações a pessoas não autorizadas.</p>
      <p><b>2.8.</b> A CONTRATANTE obriga-se a manter seus dados de contato atualizados e a responder às comunicações e solicitações da CONTRATADA no prazo máximo de <b>10 (dez) dias úteis</b>. A ausência de retorno, de informações ou de documentos a cargo da CONTRATANTE <b>não suspende nem reduz</b> suas obrigações — em especial o pagamento dos honorários — e exime a CONTRATADA de responsabilidade por prazos, obrigações ou serviços não cumpridos em razão dessa inércia.</p>`)}

    ${Cl(3, '– DAS OBRIGAÇÕES DA CONTRATADA', `
      <p>A CONTRATADA se obriga a cumprir a legislação Federal, Estadual e Municipal, desempenhando os serviços com zelo, diligência e honestidade, resguardando os interesses da CONTRATANTE, sujeitando-se ao Código de Ética Profissional do Contador.</p>
      <p><b>3.1.</b> A CONTRATADA responsabiliza-se por todos os prepostos que atuarem nos serviços ora contratados, indenizando a CONTRATANTE em caso de culpa ou dolo comprovados.</p>
      <p><b>3.1.1.</b> A CONTRATADA não se responsabilizará por multas, juros ou correções decorrentes da falta de recolhimento de obrigações, que correm por conta exclusiva da CONTRATANTE, assim como aquelas ocasionadas por falta de entrega de documentos ou por falhas nos sistemas do governo.</p>
      <p><b>3.2.</b> A CONTRATADA prestará à CONTRATANTE, pelos canais digitais e dentro do horário de expediente, as informações solicitadas relativas ao andamento dos serviços contratados.</p>
      <p><b>3.3.</b> A CONTRATADA responsabiliza-se pelos documentos e arquivos digitais a ela entregues enquanto permanecerem sob sua guarda, respondendo pelo mau uso, perda ou extravio, salvo comprovado caso fortuito ou força maior.</p>
      <p><b>3.3.1.</b> A CONTRATADA não assume responsabilidade pelas consequências de informações, declarações ou documentação inidôneas ou incompletas, nem por omissões da CONTRATANTE ou decorrentes do desrespeito à orientação prestada.</p>
      <p><b>3.4.</b> Os serviços terão por base o regime fiscal atual da CONTRATANTE (MEI, Simples Nacional, Lucro Presumido ou Lucro Real); havendo mudança de regime, os honorários serão repactuados conforme a cláusula 5.8.</p>
      <p><b>3.4.1.</b> A CONTRATADA não se responsabilizará por obrigações acessórias vencidas ou vincendas no processo de transferência de responsabilidade técnica, as quais são de responsabilidade do profissional contábil anterior.</p>
      <p><b>3.5.</b> As declarações de recebimento ou remessa para o exterior, licenças ambientais, registros junto à Marinha ou a entidades de classe ligadas ao ramo da atividade exercida não são de responsabilidade da CONTRATADA, podendo esta auxiliar nesses assuntos por mera liberalidade.</p>
      <p><b>3.6.</b> A CONTRATADA compromete-se a cumprir os prazos da legislação, observando-se em especial:</p>
      <ul>
        <li>entrega das guias de recolhimento de tributos e encargos com antecedência mínima de 02 (dois) dias do vencimento, desde que fornecidas as bases pela CONTRATANTE;</li>
        <li>entrega de balancetes até o dia 20 do 1º mês subsequente ao semestre a que se referir;</li>
        <li>entrega do Balanço Anual em até 30 dias do mês de março, e das demais Demonstrações Contábeis obrigatórias em até 60 dias após a entrega de todos os documentos e informações necessários.</li>
      </ul>
      <p><b>3.7.</b> Os prazos desta cláusula ficam suspensos enquanto a CONTRATANTE estiver em atraso com os honorários ou com o envio de documentos e informações.</p>`)}

    ${Cl(4, '– DA PROTEÇÃO DOS DADOS PESSOAIS', `
      <p>Os termos “Dado Pessoal”, “Dado Pessoal Sensível”, “Titular” e “Tratamento” deverão ser interpretados conforme a Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018).</p>
      <p><b>4.1.</b> As partes garantem que todas as operações com dados pessoais serão realizadas de acordo com a legislação aplicável e com as determinações dos órgãos reguladores, amparadas por base legal válida e adequada à prestação dos serviços contábeis, sendo vedada a utilização para finalidade distinta.</p>
      <p><b>4.2.</b> A CONTRATANTE deverá informar de maneira clara e transparente ao titular sobre o compartilhamento de seus dados, obtendo meio válido para tal operação, sob pena de arcar integralmente com as perdas e danos que causar.</p>
      <p><b>4.3.</b> A CONTRATADA manterá as informações compartilhadas em ambiente físico e/ou virtual protegido por medidas técnicas e administrativas adequadas, e manterá sigilo e confidencialidade dos dados a que tiver acesso, durante a vigência do contrato e após o seu término.</p>
      <p><b>4.4.</b> Ocorrendo qualquer incidente de segurança, a parte ciente notificará a outra em prazo razoável, informando a natureza dos dados afetados, os riscos envolvidos e as medidas adotadas.</p>
      <p><b>4.5.</b> A CONTRATADA não será responsável por perdas ou danos causados no âmbito do tratamento realizado pela CONTRATANTE, devendo esta indenizar terceiros e a CONTRATADA pelo valor integral dos prejuízos.</p>
      <p><b>4.6.</b> As partes autorizam o tratamento dos dados cadastrais da CONTRATANTE e dos FIADORES para a cobrança dos valores deste contrato, inclusive protesto, inscrição em cadastros de crédito e cessão de crédito (cláusula 11.3), com base no art. 7º, incisos V, IX e X, da LGPD.</p>`)}

    ${Cl(5, '– DOS HONORÁRIOS E DA COBRANÇA', `
      <p><b>5.1.</b> Pela execução dos serviços constantes no “Anexo 1”, a CONTRATANTE pagará à CONTRATADA, mensalmente, honorários no valor de <b>R$ ${brl(lead?.valor_honorario)}</b>, com vencimento no dia <b>${diaVenc}</b> de cada mês, referentes aos serviços do mês anterior, por <b>boleto bancário ou PIX</b> emitidos em nome da CONTRATADA (diretamente ou por instituição de pagamento por ela contratada). O pagamento só se considera feito com a compensação do valor em favor da CONTRATADA.</p>
      ${blocoObs}
      ${aberturaLinha}
      <p><b>5.3.</b> Além da mensalidade, será devido um adicional anual (13ª parcela), equivalente a uma mensalidade vigente, a ser pago até 10 de dezembro de cada exercício, destinado ao acréscimo de serviços do encerramento do exercício. No início ou rescisão no curso do exercício, esta parcela será devida proporcionalmente aos meses de vigência.</p>
      <p><b>5.4.</b> <b>Atraso.</b> Qualquer valor não pago no vencimento será acrescido, de pleno direito e independentemente de aviso, de: (a) multa de 2% (dois por cento); (b) juros de mora de 1% (um por cento) ao mês, <i>pro rata die</i>; (c) correção monetária pelo IPCA/IBGE; (d) despesas de cobrança, protesto e cartório; e (e) honorários advocatícios de <b>10% (dez por cento)</b> na cobrança extrajudicial e de <b>20% (vinte por cento)</b> na cobrança judicial, calculados sobre o débito atualizado.</p>
      <p><b>5.4.1.</b> Pagamento parcial será imputado primeiro nas despesas e encargos e depois no principal (art. 354 do Código Civil). O recebimento de valor em atraso, ou fora destas condições, é mera tolerância e não altera o contrato.</p>
      <p><b>5.5.</b> <b>Suspensão.</b> O atraso de <b>qualquer parcela</b> por mais de <b>15 (quinze) dias</b> faculta à CONTRATADA suspender a prestação dos serviços, mediante simples comunicação pelos canais da cláusula 11, até a quitação integral. A suspensão não interrompe a contagem dos honorários e não gera responsabilidade da CONTRATADA por multas, autuações ou prazos perdidos no período, que correm por conta exclusiva da CONTRATANTE.</p>
      <p><b>5.6.</b> <b>Protesto e negativação.</b> Persistindo a inadimplência, a CONTRATADA fica expressamente autorizada a promover o <b>protesto do débito em cartório</b> e a <b>inscrição da CONTRATANTE e dos FIADORES nos órgãos de proteção ao crédito</b> (Serasa, SPC, Boa Vista e congêneres), sem prejuízo da cobrança judicial ou extrajudicial do valor devido, acrescido dos encargos da cláusula 5.4.</p>
      <p><b>5.7.</b> <b>Vencimento antecipado.</b> O atraso de qualquer parcela por mais de <b>30 (trinta) dias</b>, a falência, recuperação judicial ou encerramento irregular das atividades da CONTRATANTE, ou o descumprimento de cláusula deste contrato, faculta à CONTRATADA declarar o contrato rescindido por culpa da CONTRATANTE e exigir de imediato, de uma só vez: (a) todas as parcelas vencidas, com os encargos da cláusula 5.4; (b) o valor de 1 (uma) mensalidade, correspondente ao aviso prévio da cláusula 7; (c) a 13ª parcela proporcional; (d) a multa da cláusula 7.5; e (e) a multa de fidelidade, quando houver.</p>
      <p><b>5.8.</b> <b>Reajuste.</b> Os honorários serão reajustados <b>automaticamente</b> a cada 12 (doze) meses de vigência, pela variação acumulada do IPCA/IBGE (ou do índice que o substituir), independentemente de aditivo ou de concordância da CONTRATANTE. Serão ainda repactuados quando houver mudança do regime de tributação, aumento do volume de lançamentos ou o número de empregados ultrapassar o previsto, mediante comunicação prévia de 30 (trinta) dias.</p>
      <p><b>5.9.</b> <b>Serviços extras.</b> Serviços não previstos no “Anexo 1” — tais como alteração contratual, abertura/baixa de empresa, declaração de IRPF, certidões, cálculo de tributos em atraso, retificações decorrentes de informações inidôneas, incompletas ou intempestivas da CONTRATANTE, entre outros — serão cobrados à parte, pelo valor da tabela de preços vigente da CONTRATADA ou do orçamento enviado. O aceite do orçamento pela CONTRATANTE <b>por qualquer meio escrito, inclusive e-mail ou WhatsApp</b>, torna o valor <b>certo, líquido e exigível</b>, com vencimento na data do orçamento ou, na falta desta, em 10 (dez) dias do aceite.</p>
      <p><b>5.10.</b> Os custos com livros, cópias, autenticações, reconhecimento de firmas, certificados digitais, custas, emolumentos e taxas exigidas pelos serviços públicos não estão incluídos nos honorários e deverão ser pagos ou ressarcidos à CONTRATADA pela CONTRATANTE.</p>
      <p><b>5.11.</b> Os honorários mensais são devidos a partir da <b>assinatura</b> deste contrato e por toda a sua vigência, <b>ainda que os serviços fiquem parcial ou totalmente paralisados</b> por falta de envio de informações, documentos, resposta ou de qualquer providência a cargo da CONTRATANTE. O silêncio, a indisponibilidade ou a inércia da CONTRATANTE não a desobrigam do pagamento.</p>`)}

    ${Cl(6, '– DA PROPRIEDADE INTELECTUAL', `
      <p>Todos os documentos, materiais e informações fornecidos pela CONTRATADA gozam de direitos autorais (intelectuais) e somente poderão ser utilizados pela CONTRATANTE durante a vigência do contrato, obrigando-se esta a manter sigilo e a não revelar, reproduzir ou repassar a terceiros.</p>
      <p><b>Parágrafo único.</b> O descumprimento acarretará multa, cumulativa em caso de reincidência, no valor de 2 (duas) mensalidades vigentes ou, no caso de contrato já encerrado, do último valor mensal praticado.</p>`)}

    ${Cl(7, '– DA VIGÊNCIA, RESCISÃO E TRANSFERÊNCIA', `
      <p>O presente contrato vigora por prazo indeterminado. A parte que desejar rescindi-lo sem justa causa deverá comunicar a outra, por escrito, com antecedência mínima de 30 (trinta) dias, período no qual todas as cláusulas permanecem em vigor.</p>
      <p><b>7.1.</b> No prazo do pré-aviso, a dispensa da execução de serviços pela CONTRATANTE não a desobriga do pagamento dos honorários integrais até o termo final do período. A rescisão sem o pré-aviso obriga a CONTRATANTE ao pagamento de 1 (uma) mensalidade a esse título.</p>
      <p><b>7.2.</b> A CONTRATANTE providenciará, em até 05 (cinco) dias da comunicação da rescisão, a transferência da responsabilidade técnica contábil junto aos órgãos competentes, informando à CONTRATADA o nome, endereço, responsável técnico e CRC do novo profissional, observado o Termo de Transferência de Responsabilidade Técnica previsto nas normas do CFC.</p>
      <p><b>7.3.</b> Os documentos de propriedade da CONTRATANTE que estiverem com a CONTRATADA serão devolvidos na forma das normas do CFC, independentemente de débitos. Já os <b>serviços de transição</b> — extração e envio de arquivos e bancos de dados do sistema da CONTRATADA, relatórios, suporte ao novo profissional e obrigações referentes a períodos posteriores à rescisão — são serviços extras (cláusula 5.9), executados mediante pagamento prévio e após a quitação dos valores vencidos.</p>
      <p><b>7.4.</b> A falta de pagamento nos termos das cláusulas 5.5 e 5.7, bem como a falência ou recuperação judicial da CONTRATANTE, facultará à CONTRATADA suspender imediatamente a execução dos serviços e considerar rescindido o contrato, independentemente de notificação judicial ou extrajudicial, não se responsabilizando por multas e notificações geradas em virtude da paralisação.</p>
      <p><b>7.5.</b> A parte que infringir cláusula deste contrato pagará à outra multa de 2 (duas) mensalidades vigentes, exigível por inteiro, sem prejuízo das perdas e danos. <b>A inadimplência por mais de 30 (trinta) dias é infração contratual</b> para os fins desta cláusula.</p>
      <p><b>7.6.</b> <b>Inércia / abandono pela CONTRATANTE.</b> A ausência de retorno da CONTRATANTE às comunicações da CONTRATADA, ou a falta de envio de informações, documentos ou providências a seu cargo, por período igual ou superior a <b>60 (sessenta) dias</b>, será considerada abandono contratual. Nessa hipótese, faculta-se à CONTRATADA rescindir o contrato e exigir os honorários vencidos até a efetiva rescisão, acrescidos da multa da cláusula 7.5, sem prejuízo das demais medidas de cobrança.</p>
      ${fidelidadeClausula}`)}

    ${Cl(8, '– DO VÍNCULO EMPREGATÍCIO', `
      <p>O presente contrato não gera qualquer vínculo empregatício entre as partes, ou entre a CONTRATANTE e os prepostos da CONTRATADA.</p>`)}

    ${Cl(9, '– DA FIANÇA', comEmpresa ? `
      <p><b>9.1.</b> Os FIADORES qualificados no preâmbulo, sócios da CONTRATANTE, assinam este contrato <b>em nome próprio</b>, como <b>fiadores e principais pagadores</b>, solidariamente responsáveis com a CONTRATANTE e entre si por todas as obrigações deste contrato — honorários, 13ª parcela, serviços extras aceitos, multas, encargos, despesas de cobrança e honorários advocatícios.</p>
      <p><b>9.2.</b> O sócio que assina como representante legal da CONTRATANTE declara que sua assinatura vale <b>também, e de forma autônoma, como fiador em nome próprio</b>.</p>
      <p><b>9.3.</b> Os FIADORES renunciam expressamente aos benefícios de ordem e de divisão e às faculdades dos arts. 827, 829, parágrafo único, 830, 835 e 838 do Código Civil, na máxima extensão permitida em lei.</p>
      <p><b>9.4.</b> A fiança vigora até a extinção do contrato e a quitação integral de todas as obrigações, ainda que o contrato seja prorrogado ou os honorários reajustados. A saída do fiador do quadro social não o libera das obrigações vencidas até a data em que a CONTRATADA for comunicada por escrito da alteração e for apresentado novo fiador idôneo.</p>
      <p><b>9.5.</b> O cônjuge do fiador casado assina este contrato concedendo a <b>outorga conjugal</b> exigida pelo art. 1.647, III, do Código Civil. Cada FIADOR declara, sob as penas da lei, que o estado civil informado é verdadeiro; a declaração falsa não invalida a sua responsabilidade pessoal.</p>` : `
      <p><b>9.1.</b> Sendo a CONTRATANTE pessoa física, ela responde pessoalmente por todas as obrigações deste contrato; constituída a empresa, aplica-se a cláusula 1.1.</p>`)}

    ${Cl(10, '– DO TÍTULO EXECUTIVO E DA ASSINATURA ELETRÔNICA', `
      <p><b>10.1.</b> As partes, FIADORES e cônjuges anuentes reconhecem como válida a assinatura deste contrato por meio eletrônico, com identificação do signatário (nome, CPF, e-mail/telefone, IP, data e hora) e verificação de integridade do documento pelo provedor de assinatura, nos termos da MP nº 2.200-2/2001 (art. 10, § 2º) e da Lei nº 14.063/2020.</p>
      <p><b>10.2.</b> Este contrato constitui <b>título executivo extrajudicial</b> (art. 784, III, do Código de Processo Civil), <b>dispensada a assinatura de testemunhas</b> por ter sido assinado eletronicamente com integridade conferida pelo provedor de assinatura (art. 784, § 4º, do CPC).</p>
      <p><b>10.3.</b> São líquidos e exigíveis por este título: as mensalidades pelo valor da cláusula 5.1 (com os reajustes da cláusula 5.8), a 13ª parcela, os serviços extras aceitos na forma da cláusula 5.9, as multas e os encargos da cláusula 5.4, apurados por simples cálculo aritmético.</p>`)}

    ${Cl(11, '– DAS COMUNICAÇÕES E DISPOSIÇÕES GERAIS', `
      <p><b>11.1.</b> Valem como comunicação, notificação e constituição em mora as mensagens enviadas aos <b>e-mails e números de WhatsApp</b> informados neste contrato ou no cadastro da CONTRATANTE e dos FIADORES, que se obrigam a mantê-los atualizados. A mensagem enviada ao contato cadastrado considera-se recebida, ainda que não lida.</p>
      <p><b>11.2.</b> A tolerância de qualquer das partes quanto ao descumprimento de cláusula é mera liberalidade e não implica novação, renúncia ou alteração do contrato.</p>
      <p><b>11.3.</b> A CONTRATADA poderá ceder ou transferir os créditos deste contrato, ou contratar terceiros para a sua cobrança, independentemente de anuência da CONTRATANTE e dos FIADORES, que desde já se dão por cientes (art. 290 do Código Civil).</p>
      <p><b>11.4.</b> Este contrato obriga as partes, os FIADORES e seus herdeiros e sucessores, inclusive em caso de transformação, incorporação, fusão, cisão ou alteração do quadro social da CONTRATANTE.</p>
      <p><b>11.5.</b> Se alguma cláusula for considerada inválida, as demais continuam válidas.</p>`)}

    ${Cl(12, '– DO FORO', `
      <p>Fica eleito o foro da comarca de ${foroComarca}, sede da CONTRATADA, para dirimir as questões oriundas deste instrumento, renunciando as partes a qualquer outro, por mais privilegiado que seja.</p>`)}

    <p style="margin-top:14pt">E, por estarem assim justas e contratadas, as partes assinam o presente instrumento eletronicamente.</p>
    <p style="text-align:center; margin-top:10pt">${dataExtenso()}</p>

    <table class="sigs">
      <tr>
        <td class="sig">
          <div class="sig-line"></div>
          <div class="sig-name">${k.razao}</div>
          <div class="sig-role">CONTRATADA</div>
        </td>
        <td class="sig">
          <div class="sig-line"></div>
          <div class="sig-name">${nomeContratante}</div>
          <div class="sig-role">CONTRATANTE${comEmpresa ? `, por seu representante ${esc(val(cliente.cli_nome_completo))}` : ''}</div>
        </td>
      </tr>
    </table>
    ${tabelaFiadores}
    <p style="font-size:8.5pt;color:#6b7280;margin-top:14pt;text-align:center">Documento assinado eletronicamente — dispensadas testemunhas (art. 784, § 4º, do CPC). A página de verificação do provedor de assinatura integra este contrato.</p>

${ANEXO_1}    <div class="foot">${k.razao} · CNPJ ${k.cnpj} · ${k.endereco}${k.site ? ` · ${k.site}` : ''}</div>
  </div>
</body></html>`
}
