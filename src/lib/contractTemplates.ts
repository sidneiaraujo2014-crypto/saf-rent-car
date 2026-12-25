import { Client, CompanyConfig, Contract, ContractType, Party, Vehicle } from '../types/erp';
import { buildContractRgpdClause, parseRgpdConsentFromNotes, resolveLegalCompanyIdentity } from './rgpdConsent';

export interface LegalContractTemplate {
  id: string;
  order: number;
  name: string;
  shortName: string;
  type: ContractType;
  category: 'rental' | 'tvde' | 'sale' | 'operational';
  body: string;
}

export const LEGAL_VALIDATION_NOTICE =
  'AVISO LEGAL: Esta minuta contratual é um modelo de apoio operacional gerado pelo SAF RENT A CAR ERP 10.0 e está sujeita a validação e revisão jurídica profissional por advogado ou solicitador antes da sua utilização vinculativa.';

export const LEGAL_CONTRACT_TEMPLATES: LegalContractTemplate[] = [
  {
    id: 'tpl_01_aluguer_particular',
    order: 1,
    name: '01. Aluguer Particular (Rent-a-Car)',
    shortName: 'Aluguer Particular',
    type: 'rental',
    category: 'rental',
    body: `CONTRATO DE ALUGUER DE VEÍCULO AUTOMÓVEL SEM CONDUTOR — N.º {{numero_contrato}}

ENTRE:
1.ª OUTORGANTE (LOCADORA): {{empresa}} (nome comercial {{nome_comercial}}), NIPC/CNPJ {{nif_empresa}}, com sede em {{morada_empresa}}, telefone {{telefone_empresa}}, e-mail {{email_empresa}}.
2.º OUTORGANTE (LOCATÁRIO): {{cliente}}, NIF/CPF {{nif_cliente}}, morada {{morada_cliente}}, telefone {{telefone_cliente}}, titular da Carta de Condução n.º {{carta_cliente}}.
CONDUTOR ADICIONAL: {{condutor_adicional}}.

CLÁUSULA 1.ª (OBJETO — VIATURA)
A LOCADORA cede em regime de aluguer sem condutor ao LOCATÁRIO a viatura {{viatura}}, Matrícula {{matricula}}, VIN/Chassis {{vin}}, cor {{cor}}, combustível {{combustivel}}, com {{km_inicial}} km registados à entrega.

CLÁUSULA 2.ª (PERÍODO E LOCAIS)
O aluguer vigora de {{inicio}} até {{fim}} ({{diarias}} diárias).
Local de Entrega: {{local_entrega}} | Local de Recolha: {{local_recolha}}.
Renovação Automática: {{renovacao_automatica}}.

CLÁUSULA 3.ª (PREÇO, IVA, EXTRAS E CAUÇÃO)
Tarifa base: {{tarifa}} ({{ciclo}}) | Descontos: {{descontos}} | Extras e Seguros: {{extras}} | IVA ({{taxa_iva}}%): {{iva}}
VALOR TOTAL DO ALUGUER: {{valor_total}} | Valor Pago: {{valor_pago}} | Valor Pendente: {{valor_pendente}}.
CAUÇÃO (separada da receita): {{caucao}} | Franquia de Seguro: {{franquia}}.

CLÁUSULA 4.ª (QUILOMETRAGEM E COMBUSTÍVEL)
Regime de Quilometragem: {{politica_km}} | Política de Combustível: {{politica_combustivel}}.
Horas adicionais, quilómetros excedentes, combustível em falta, portagens (Via Verde), limpeza extraordinária e danos não cobertos por seguro serão debitados no fecho do contrato.

CLÁUSULA 5.ª (RESPONSABILIDADES E FORO)
O LOCATÁRIO obriga-se a cumprir o Código da Estrada, zelar pela conservação do veículo e comunicar de imediato qualquer sinistro ou avaria. Para qualquer litígio é competente o foro da comarca da sede da LOCADORA.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_02_aluguer_tvde',
    order: 2,
    name: '02. Aluguer TVDE (Uber / Bolt)',
    shortName: 'Aluguer TVDE',
    type: 'tvde',
    category: 'tvde',
    body: `CONTRATO DE ALUGUER DE VIATURA E PRESTAÇÃO DE SERVIÇOS TVDE — N.º {{numero_contrato}}

PRIMEIRA OUTORGANTE (LOCADORA / OPERADOR TVDE): {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, com sede em {{morada_empresa}}, telefone {{telefone_empresa}}, e-mail {{email_empresa}}.
SEGUNDO OUTORGANTE (LOCATÁRIO / MOTORISTA TVDE): {{cliente}}, NIF {{nif_cliente}}, Doc. Identificação (BI/CC/CR) {{documento_cliente}} (val. {{validade_documento_cliente}}), Carta de Condução n.º {{carta_cliente}}, CMTVDE {{certificado_tvde}}, morada {{morada_cliente}}, telemóvel {{telefone_cliente}}, e-mail {{email_cliente}}.

RESUMO OPERACIONAL E FINANCEIRO:
Viatura: {{viatura}} | Matrícula: {{matricula}} | Chassis/VIN: {{vin}} | Cor: {{cor}} | Combustível: {{combustivel}} | KM Saída: {{km_inicial}} km
Data/Hora Saída: {{inicio}} | Data/Hora Retorno: {{retorno_texto}} | Periodicidade Fechamento: {{periodicidade_pgto}} | Próximo Fechamento/Vencimento: {{proximo_fechamento}}
Aluguer Base ({{ciclo}}): {{tarifa}} | IVA ({{taxa_iva}}%): {{iva}} | Aluguer + IVA: {{valor_total}} | Caução: {{caucao}} | Franquia Máxima: {{franquia}}
Cartão Frota Combustão: {{cartao_frota}} | Cartão Frota Elétrico: {{cartao_eletrico}}

CLÁUSULA PRIMEIRA (OBJETO — ATIVIDADE TVDE)
O Motorista de TVDE compromete-se a prestar à {{empresa}} os serviços de condução do veículo ligeiro acima identificado, no âmbito da atividade de transporte individual e remunerado de passageiros em veículo descaracterizado a partir de plataforma eletrónica (TVDE), nos termos da Lei n.º 45/2018, de 10 de agosto.

CLÁUSULA SEGUNDA (AUTONOMIA DE HORÁRIOS)
Os serviços serão prestados pelo Motorista de TVDE nas datas e horários determinados pelo próprio motorista, com total liberdade e discricionariedade, respeitando os limites legais de condução e descanso.

CLÁUSULA TERCEIRA (OBRIGAÇÕES, DOCUMENTAÇÃO, SINISTROS E FRANQUIA)
1. O Motorista obriga-se a respeitar integralmente o Código da Estrada e a Lei n.º 45/2018 e a manter atualizadas cópias do CC/BI/CR, Carta de Condução categoria B com averbamento Grupo 2, Certificado CMTVDE emitido pelo IMT, I.P. e Registo Criminal.
2. O Motorista é financeiramente responsável por todas as coimas, portagens e infrações decorrentes da condução do veículo.
3. Em caso de acidente rodoviário, é proibida a assunção de culpa sem autorização prévia da empresa, devendo o sinistro ser participado às autoridades policiais.
4. É proibido o uso da viatura fora do território nacional sem autorização escrita prévia da {{empresa}}.
5. Seguro e Participação Obrigatória: em caso de sinistro, o Motorista assume a participação obrigatória (franquia) limitada ao valor máximo de {{franquia}}, bem como custos de imobilização e danos por culpa ou negligência.

CLÁUSULA QUARTA (CONDIÇÕES FINANCEIRAS E FECHAMENTO SEMANAL AUTOMÁTICO)
1. O Motorista de TVDE compromete-se a pagar o valor de {{tarifa}} ({{ciclo}}) — total com IVA {{valor_total}} — pelo aluguer da viatura com utilização diária e integral (24/7) nas plataformas TVDE (Uber / Bolt).
2. Depósito caução: {{caucao}}, reembolsável no encerramento após conferência da viatura, multas, portagens e débitos pendentes.
3. Os acertos referentes aos ganhos gerados nas plataformas TVDE e deduções operacionais ocorrem semanalmente (ciclo Segunda a Domingo, próximo fechamento em {{proximo_fechamento}}, próximo ciclo {{proximo_ciclo}}), mediante emissão de recibo verde ou fatura.
4. Dados Bancários do Motorista — IBAN: {{iban_cliente}} | Titular: {{cliente}}.

CLÁUSULA QUINTA (ENTREGA, INSPEÇÕES E SUBSTITUIÇÃO)
A entrega da viatura é acompanhada de relatório/checklist digital do estado geral e quilometragem ({{km_inicial}} km). Inspeções conjuntas poderão ocorrer a cada 30 dias (aviso mínimo 24h). A empresa reserva-se o direito de substituir a viatura notificando com 48h de antecedência.

CLÁUSULA SEXTA (USO EXCLUSIVO TVDE, CLÁUSULA PENAL E DURAÇÃO)
1. O veículo destina-se exclusivamente à atividade TVDE mediante reservas em plataforma eletrónica, sendo proibida a angariação na via pública ou em praças de táxi.
2. Em caso de incumprimento contratual grave aplica-se cláusula penal compensatória de 1.500,00 €.
3. Duração e Rescisão: {{duracao_rescisao_texto}}. Em caso de rescisão, o Motorista devolverá imediatamente a viatura, chaves, documentos e cartões de frota em perfeito estado.

---
TERMO DE CONSCIÊNCIA — REGRAS E DIRETRIZES OPERACIONAIS
Entre {{empresa}} (PRIMEIRA CONTRAENTE) e {{cliente}}, NIF {{nif_cliente}} (SEGUNDO CONTRAENTE), é expressamente acordado o desconto semanal no fechamento do motorista dos seguintes valores apurados:
1. Valor do ALUGUER semanal da viatura ({{tarifa}} / {{valor_total}} c/ IVA);
2. Valor integral de portagens VIA VERDE associadas à matrícula {{matricula}};
3. Valor integral de abastecimentos / carregamentos no CARTÃO FROTA ({{cartao_frota}} / {{cartao_eletrico}});
4. Taxa administrativa de 6% sobre a faturação bruta semanal das plataformas TVDE (quando aplicável);
5. Valor de CAUÇÃO ({{caucao}}), devolvido no encerramento do contrato caso não existam avarias, danos, multas ou débitos pendentes.

---
ACORDO DE ISENÇÃO DE HORÁRIO DE TRABALHO
Nos termos da atividade TVDE regulada pelo art.º 13.º da Lei n.º 45/2018, o SEGUNDO CONTRAENTE declara não ficar sujeito aos limites máximos do período normal de trabalho, mantendo integral autonomia para definir os seus dias e períodos de condução e descanso, sem prejuízo do descanso diário e semanal obrigatório.

---
ANEXO II — DECLARAÇÃO DE DÍSTICOS OBRIGATÓRIOS TVDE
{{cliente}}, NIF {{nif_cliente}}, Carta de Condução {{carta_cliente}}, declara obrigar-se a afixar de forma amovível e visível os dísticos obrigatórios TVDE no lado direito do vidro da frente e no lado esquerdo do vidro da retaguarda, abstendo-se de conduzir em atividade TVDE sem os mesmos e responsabilizando-se por qualquer coima decorrente da sua ausência.

---
TERMO DE ENCERRAMENTO (PARA PREENCHIMENTO NA DEVOLUÇÃO)
Data de Encerramento: ____/____/______ | Combustível: _____/_____ | Quilometragem Final: ____________ km
Devolução da viatura {{viatura}}, Matrícula {{matricula}}, VIN {{vin}}, conforme auto/checklist de devolução anexo.

Feito em {{local_emissao}}, aos {{data}}, em duas vias de igual teor.`,
  },
  {
    id: 'tpl_03_aluguer_slot',
    order: 3,
    name: '03. Aluguer SLOT (Gestão de Frota / Plataforma)',
    shortName: 'Aluguer SLOT',
    type: 'slot',
    category: 'tvde',
    body: `CONTRATO DE GESTÃO E ALUGUER DE SLOT TVDE — N.º {{numero_contrato}}

OPERADOR TVDE: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
PARCEIRO / MOTORISTA SLOT: {{cliente}}, NIF {{nif_cliente}}, contacto {{telefone_cliente}}.

CLÁUSULA 1.ª (OBJETO)
O presente contrato regula a disponibilização de enquadramento operacional (SLOT) nas plataformas eletrónicas TVDE associadas à viatura {{viatura}} — Matrícula {{matricula}} (VIN {{vin}}).

CLÁUSULA 2.ª (VIGÊNCIA E REMUNERAÇÃO)
Vigência: {{inicio}} até {{fim}} | Taxa de Gestão / SLOT: {{tarifa}} ({{ciclo}}) | Total Contratado: {{valor_total}} | Caução: {{caucao}}.

CLÁUSULA 3.ª (ACERTO FINANCEIRO E CUMPRIMENTO FISCAL)
Os rendimentos líquidos apurados nas plataformas são transferidos semanalmente após dedução da taxa SLOT, despesas de portagens, combustível acordado e retenções legais aplicáveis.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_04_comodato',
    order: 4,
    name: '04. Contrato de Comodato de Viatura',
    shortName: 'Comodato',
    type: 'comodato',
    category: 'operational',
    body: `CONTRATO DE COMODATO DE VEÍCULO AUTOMÓVEL — N.º {{numero_contrato}}

COMODANTE: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
COMODATÁRIO: {{cliente}}, NIF {{nif_cliente}}, morada {{morada_cliente}}, Carta de Condução {{carta_cliente}}.

CLÁUSULA 1.ª (ENTREGA GRATUITA TEMPORÁRIA)
Pelo presente contrato (art.º 1129.º do Código Civil), a COMODANTE entrega gratuitamente ao COMODATÁRIO, para uso exclusivo acordado, a viatura {{viatura}}, Matrícula {{matricula}}, VIN {{vin}}, com {{km_inicial}} km.

CLÁUSULA 2.ª (PRAZO E RESTITUIÇÃO)
O comodato vigora de {{inicio}} a {{fim}}, obrigando-se o COMODATÁRIO a restituir o veículo no final do prazo ou mediante interpelação escrita, no mesmo estado de conservação registado na vistoria de entrega.

CLÁUSULA 3.ª (DESPESAS E RESPONSABILIDADE)
Combustível, portagens, estacionamento, coimas e danos causados por negligência correm por conta exclusiva do COMODATÁRIO. Caução de garantia (se aplicável): {{caucao}}.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_05_prestacao_servicos',
    order: 5,
    name: '05. Contrato de Prestação de Serviços',
    shortName: 'Prestação de Serviços',
    type: 'service_agreement',
    category: 'operational',
    body: `CONTRATO DE PRESTAÇÃO DE SERVIÇOS — N.º {{numero_contrato}}

CONTRATANTE: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
PRESTADOR DE SERVIÇOS: {{cliente}}, NIF {{nif_cliente}}, morada {{morada_cliente}}, IBAN {{iban_cliente}}.

CLÁUSULA 1.ª (OBJETO)
O PRESTADOR obriga-se a prestar serviços de condução/apoio operacional com autonomia técnica, podendo utilizar a viatura {{viatura}} (Matrícula {{matricula}}) entre {{inicio}} e {{fim}}.

CLÁUSULA 2.ª (HONORÁRIOS E FATURAÇÃO)
Pela execução dos serviços, o valor contratado/referência é de {{valor_total}} (IVA {{taxa_iva}}%: {{iva}}), liquidado contra emissão de fatura-recibo eletrónica conforme regime fiscal vigente.

CLÁUSULA 3.ª (INEXISTÊNCIA DE VÍNCULO LABORAL E CONFIDENCIALIDADE)
O presente contrato não configura contrato de trabalho subordinado, comprometendo-se as partes a total sigilo comercial e cumprimento integral do RGPD.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_06_uber_eats',
    order: 6,
    name: '06. Aluguer para Entregas (Uber Eats / Glovo / Estafeta)',
    shortName: 'Uber Eats / Entregas',
    type: 'uber_eats',
    category: 'tvde',
    body: `CONTRATO DE ALUGUER DE VIATURA PARA SERVIÇOS DE ENTREGAS (UBER EATS) — N.º {{numero_contrato}}

LOCADORA: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
ESTAFETA / LOCATÁRIO: {{cliente}}, NIF {{nif_cliente}}, contacto {{telefone_cliente}}, Carta de Condução {{carta_cliente}}.

CLÁUSULA 1.ª (VIATURA)
A LOCADORA aluga ao ESTAFETA a viatura {{viatura}}, Matrícula {{matricula}}, VIN {{vin}}, para atividade de entregas urbanas e distribuição alimentar/encomendas.

CLÁUSULA 2.ª (PRAZO, RENDA E CAUÇÃO)
Período: {{inicio}} a {{fim}} | Tarifa {{ciclo}}: {{tarifa}} | Total: {{valor_total}} | Caução: {{caucao}} | Franquia: {{franquia}}.

CLÁUSULA 3.ª (CONDIÇÕES DE USO)
É obrigatória a limpeza interior (isentando odores alimentares), respeito estrito pelos limites de quilometragem ({{politica_km}}) e revisões programadas.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_07_aluguer_opcao_compra',
    order: 7,
    name: '07. Aluguer com Opção de Compra (Rent-to-Own)',
    shortName: 'Opção de Compra',
    type: 'rent_to_own',
    category: 'rental',
    body: `CONTRATO DE ALUGUER DE VIATURA COM OPÇÃO DE COMPRA — N.º {{numero_contrato}}

LOCADORA / PROPRIETÁRIA: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
LOCATÁRIO / OPTANTE: {{cliente}}, NIF {{nif_cliente}}, morada {{morada_cliente}}, Carta de Condução {{carta_cliente}}.

CLÁUSULA 1.ª (VIATURA E VALOR)
A LOCADORA cede o gozo temporário com opção de aquisição final da viatura {{viatura}}, Matrícula {{matricula}}, VIN {{vin}}, {{km_inicial}} km.

CLÁUSULA 2.ª (RENDAS E OPÇÃO DE AQUISIÇÃO)
Vigência: {{inicio}} até {{fim}} | Renda {{ciclo}}: {{tarifa}} | Valor Contratado: {{valor_total}} | Caução/Entrada: {{caucao}}.
Cumpridas pontualmente todas as rendas sem incumprimento, o LOCATÁRIO poderá exercer a opção de compra pelo valor residual acordado em aditamento ou cláusula especial.

CLÁUSULA 3.ª (RESERVA DE PROPRIEDADE E INCUMPRIMENTO)
Até à liquidação integral e transferência no registo automóvel (IRN/DETRAN), a propriedade plena mantém-se na titularidade da LOCADORA.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_08_trabalho_tvde',
    order: 8,
    name: '08. Contrato de Trabalho Motorista TVDE',
    shortName: 'Trabalho TVDE',
    type: 'tvde_work',
    category: 'tvde',
    body: `MINUTA DE CONTRATO DE TRABALHO — MOTORISTA TVDE — N.º {{numero_contrato}}

ENTIDADE EMPREGADORA: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
TRABALHADOR (MOTORISTA TVDE): {{cliente}}, NIF {{nif_cliente}}, morada {{morada_cliente}}, Carta de Condução {{carta_cliente}}.

CLÁUSULA 1.ª (FUNÇÕES E INSTRUMENTO DE TRABALHO)
O TRABALHADOR é admitido para exercer funções de Motorista TVDE ao serviço da EMPREGADORA, ficando afeta a viatura {{viatura}}, Matrícula {{matricula}}, exclusivamente para uso profissional.

CLÁUSULA 2.ª (DURAÇÃO E RETRIBUIÇÃO)
Início de vigência: {{inicio}} | Termo previsto (se aplicável): {{fim}} | Remuneração/Referência contratada: {{valor_total}} (sujeita a descontos legais de Segurança Social e IRS).

CLÁUSULA 3.ª (DEVERES PROFISSIONAIS)
O TRABALHADOR compromete-se a manter válidos o CMTVDE, registo criminal e aptidão médica, respeitar os tempos de condução e repouso e conservar a viatura em perfeito estado.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_09_venda_com_garantia',
    order: 9,
    name: '09. Contrato de Venda de Viatura com Garantia Legal',
    shortName: 'Venda c/ Garantia',
    type: 'sale_warranty',
    category: 'sale',
    body: `CONTRATO DE COMPRA E VENDA DE VEÍCULO USADO COM GARANTIA — N.º {{numero_contrato}}

VENDEDORA: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
COMPRADOR: {{cliente}}, NIF {{nif_cliente}}, morada {{morada_cliente}}, contacto {{telefone_cliente}}.

CLÁUSULA 1.ª (OBJETO DA VENDA)
A VENDEDORA vende ao COMPRADOR a viatura {{viatura}}, Matrícula {{matricula}}, VIN/Chassis {{vin}}, ano {{ano}}, combustível {{combustivel}}, com {{km_inicial}} km reais verificados à data de {{inicio}}.

CLÁUSULA 2.ª (PREÇO E FORMA DE PAGAMENTO)
Preço global de venda: {{valor_total}} (IVA incluído/regime aplicável: {{taxa_iva}}%). Sinal/Entrada: {{caucao}} | Pago: {{valor_pago}} | Pendente: {{valor_pendente}}.

CLÁUSULA 3.ª (GARANTIA)
Nos termos do Decreto-Lei n.º 84/2021 (Portugal) / legislação de defesa do consumidor aplicável, a viatura beneficia de garantia legal de conformidade, excluindo peças de desgaste normal e avarias decorrentes de má utilização ou falta de revisão periódica.

CLÁUSULA 4.ª (TRANSFERÊNCIA DE PROPRIEDADE)
O registo de propriedade será efetuado após boa cobrança integral do preço acordado.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_10_venda_entre_profissionais',
    order: 10,
    name: '10. Contrato de Venda Entre Profissionais (B2B)',
    shortName: 'Venda Profissionais',
    type: 'sale_b2b',
    category: 'sale',
    body: `CONTRATO DE COMPRA E VENDA DE VIATURA ENTRE PROFISSIONAIS (B2B) — N.º {{numero_contrato}}

VENDEDORA (PROFISSIONAL): {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
COMPRADOR (PROFISSIONAL / STAND): {{cliente}}, NIPC/CNPJ {{nif_cliente}}, morada {{morada_cliente}}.

CLÁUSULA 1.ª (VIATURA)
Transação comercial entre profissionais do setor automóvel referente à viatura {{viatura}}, Matrícula {{matricula}}, VIN {{vin}}, {{km_inicial}} km.

CLÁUSULA 2.ª (PREÇO E CONDIÇÃO DE ENTREGA)
Valor de transação B2B: {{valor_total}} | Sinal: {{caucao}} | Pago: {{valor_pago}} | Pendente: {{valor_pendente}}.
A viatura é vendida no estado físico, mecânico e documental em que se encontra, tendo sido inspecionada pelo COMPRADOR profissional, não sendo aplicável o regime de garantia de bens de consumo.

CLÁUSULA 3.ª (ENCARGOS E REGISTO)
A partir da data de entrega ({{inicio}}), toda a responsabilidade civil, fiscal (IUC), portagens e contraordenações transfere-se para o COMPRADOR.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_11_venda_garantia_comercial',
    order: 11,
    name: '11. Venda de Viatura com Garantia Comercial Alargada',
    shortName: 'Venda Garantia Comercial',
    type: 'sale_commercial_warranty',
    category: 'sale',
    body: `CONTRATO DE VENDA COM GARANTIA COMERCIAL — N.º {{numero_contrato}}

VENDEDORA: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
COMPRADOR: {{cliente}}, NIF {{nif_cliente}}, morada {{morada_cliente}}.

CLÁUSULA 1.ª (IDENTIFICAÇÃO DA VIATURA)
Viatura: {{viatura}} | Matrícula: {{matricula}} | VIN: {{vin}} | Odómetro: {{km_inicial}} km.

CLÁUSULA 2.ª (PREÇO)
Preço total de venda com garantia comercial incluída: {{valor_total}} (IVA {{taxa_iva}}%: {{iva}}).

CLÁUSULA 3.ª (TERMOS DA GARANTIA COMERCIAL)
Para além dos direitos legais imperativos, a VENDEDORA concede garantia comercial válida de {{inicio}} até {{fim}}, cobrindo motor, caixa de velocidades e componentes expressamente discriminados no certificado anexo, condicionada à realização das revisões programadas em oficina autorizada.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_12_repasse_profissional',
    order: 12,
    name: '12. Contrato de Repasse Profissional (Comércio Automóvel)',
    shortName: 'Repasse Profissional',
    type: 'pro_resale',
    category: 'sale',
    body: `CONTRATO DE REPASSE PROFISSIONAL DE VEÍCULO — N.º {{numero_contrato}}

CEDENTE / VENDEDORA: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}.
ADQUIRENTE (COMERCIANTE): {{cliente}}, NIF/CNPJ {{nif_cliente}}, morada {{morada_cliente}}.

CLÁUSULA 1.ª (OBJETO DE REPASSE)
A CEDENTE efetua o repasse profissional ao ADQUIRENTE da viatura {{viatura}}, Matrícula {{matricula}}, VIN {{vin}}, com {{km_inicial}} km, por preço especial de revenda.

CLÁUSULA 2.ª (PREÇO E CONDIÇÕES)
Valor de repasse: {{valor_total}} | Pago: {{valor_pago}} | Pendente: {{valor_pendente}}.
O ADQUIRENTE declara ter verificado mecânica, carroçaria e documentação, assumindo a viatura no estado em que se encontra para posterior preparação ou revenda por sua conta e risco.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_13_venda_viatura_avariada',
    order: 13,
    name: '13. Contrato de Venda de Viatura Avariada / Salvado',
    shortName: 'Venda Viatura Avariada',
    type: 'sale_damaged',
    category: 'sale',
    body: `CONTRATO DE COMPRA E VENDA DE VIATURA AVARIADA / PARA REPARAÇÃO — N.º {{numero_contrato}}

VENDEDORA: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
COMPRADOR: {{cliente}}, NIF {{nif_cliente}}, morada {{morada_cliente}}.

CLÁUSULA 1.ª (ESTADO EXPRESSO DE AVARIA)
O COMPRADOR declara expressamente ter pleno conhecimento de que a viatura {{viatura}}, Matrícula {{matricula}}, VIN {{vin}} ({{km_inicial}} km) apresenta avarias mecânicas, elétricas ou estruturais e é adquirida especificamente para reparação, reconstrução ou aproveitamento de peças.

CLÁUSULA 2.ª (PREÇO REDUZIDO E ACEITAÇÃO)
Em razão do estado declarado, o preço reduzido acordado é de {{valor_total}}. O COMPRADOR aceita expressamente as desconformidades existentes, dispensando garantia sobre as avarias conhecidas e declaradas.

CLÁUSULA 3.ª (REMOÇÃO E REGISTO)
O transporte (reboque) e regularização documental correm por conta do COMPRADOR a partir de {{inicio}}.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_14_retoma',
    order: 14,
    name: '14. Contrato de Retoma de Viatura',
    shortName: 'Retoma',
    type: 'trade_in',
    category: 'sale',
    body: `CONTRATO DE RETOMA DE VEÍCULO AUTOMÓVEL — N.º {{numero_contrato}}

EMPRESA ADQUIRENTE: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
PROPRIETÁRIO / CLIENTE (RETOMA): {{cliente}}, NIF {{nif_cliente}}, morada {{morada_cliente}}.

CLÁUSULA 1.ª (IDENTIFICAÇÃO DA VIATURA RETOMADA)
O CLIENTE entrega em retoma a viatura {{viatura}}, Matrícula {{matricula}}, VIN {{vin}}, com {{km_inicial}} km, declarando ser seu legítimo proprietário e que a mesma se encontra livre de ónus, penhoras, reservas de propriedade ou encargos fiscais/portagens em dívida.

CLÁUSULA 2.ª (VALOR DA AVALIAÇÃO DE RETOMA)
O valor atribuído à retoma é de {{valor_total}}, a abater na aquisição ou conta-corrente acordada entre as partes na data de {{inicio}}.

CLÁUSULA 3.ª (DOCUMENTAÇÃO)
O CLIENTE entrega o DUA/CRV, chaves completas, comprovativo de IUC/IPVA liquidado e ficha de inspeção periódica.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_15_pagamento_prestacoes',
    order: 15,
    name: '15. Acordo / Contrato de Pagamento em Prestações',
    shortName: 'Pagamento em Prestações',
    type: 'installment_sale',
    category: 'sale',
    body: `CONTRATO DE VENDA / RECONHECIMENTO DE DÍVIDA COM PAGAMENTO EM PRESTAÇÕES — N.º {{numero_contrato}}

CREDORA / VENDEDORA: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
DEVEDOR / COMPRADOR: {{cliente}}, NIF {{nif_cliente}}, morada {{morada_cliente}}, contacto {{telefone_cliente}}.

CLÁUSULA 1.ª (OBJETO E MONTANTE)
Refere-se à viatura {{viatura}}, Matrícula {{matricula}}, VIN {{vin}}, no valor global de {{valor_total}}, com entrada inicial/sinal de {{valor_pago}} e saldo remanescente de {{valor_pendente}}.

CLÁUSULA 2.ª (PLANO PRESTACIONAL)
O saldo remanescente será liquidado em prestações com periodicidade {{ciclo}} no valor unitário de {{tarifa}}, entre {{inicio}} e {{fim}}, por transferência para o IBAN da CREDORA.

CLÁUSULA 3.ª (RESERVA DE PROPRIEDADE E MORA)
A falta de pagamento de duas prestações consecutivas ou o atraso superior a 15 dias implica o vencimento imediato das restantes, acrescidas de juros de mora legais e custos administrativos.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_16_promessa_compra_venda',
    order: 16,
    name: '16. Contrato-Promessa de Compra e Venda de Viatura',
    shortName: 'Promessa Compra/Venda',
    type: 'sale_promise',
    category: 'sale',
    body: `CONTRATO-PROMESSA DE COMPRA E VENDA DE VEÍCULO AUTOMÓVEL — N.º {{numero_contrato}}

PROMITENTE VENDEDORA: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}, sede em {{morada_empresa}}.
PROMITENTE COMPRADOR: {{cliente}}, NIF {{nif_cliente}}, morada {{morada_cliente}}.

CLÁUSULA 1.ª (PROMESSA)
A PROMITENTE VENDEDORA promete vender e o PROMITENTE COMPRADOR promete comprar a viatura {{viatura}}, Matrícula {{matricula}}, VIN {{vin}}, com {{km_inicial}} km.

CLÁUSULA 2.ª (PREÇO, SINAL E PRAZO DO CONTRATO DEFINITIVO)
Preço global prometido: {{valor_total}}.
A título de sinal e princípio de pagamento é entregue nesta data o montante de {{caucao}} (pago: {{valor_pago}}), devendo o remanescente ({{valor_pendente}}) ser liquidado até {{fim}}, data limite para celebração do contrato definitivo e transferência de propriedade.

CLÁUSULA 3.ª (REGIME DO SINAL — ART.º 442.º CÓDIGO CIVIL)
Em caso de incumprimento definitivo por parte do PROMITENTE COMPRADOR, a PROMITENTE VENDEDORA faz seu o sinal entregue; em caso de incumprimento da VENDEDORA, restituirá o sinal em dobro.

{{local_emissao}}, {{data}}`,
  },
  {
    id: 'tpl_17_termo_entrega_devolucao',
    order: 17,
    name: '17. Termo de Entrega e Devolução de Viatura',
    shortName: 'Termo Entrega/Devolução',
    type: 'handover_term',
    category: 'operational',
    body: `TERMO OFICIAL DE ENTREGA E DEVOLUÇÃO DE VIATURA — N.º {{numero_contrato}}

ENTIDADE PROPRIETÁRIA / LOCADORA: {{empresa}} ({{nome_comercial}}), NIPC {{nif_empresa}}.
RESPONSÁVEL / CONDUTOR: {{cliente}}, NIF {{nif_cliente}}, Carta de Condução {{carta_cliente}}, Tel. {{telefone_cliente}}.

DADOS DA VIATURA:
Marca / Modelo: {{viatura}} | Matrícula: {{matricula}} | VIN: {{vin}} | Combustível: {{combustivel}}.

REGISTO OPERACIONAL:
Data de Entrega: {{inicio}} | Local: {{local_entrega}} | Quilometragem de Saída: {{km_inicial}} km.
Data Prevista / Efetiva de Devolução: {{fim}} | Local: {{local_recolha}} | Quilometragem de Chegada: {{km_final}} km.
Política de Combustível: {{politica_combustivel}} | Caução Associada: {{caucao}}.

DECLARAÇÃO:
O condutor declara receber a viatura identificada juntamente com a documentação legal obrigatória, chaves e acessórios verificados no Checklist Digital de Vistoria, responsabilizando-se integralmente pela sua guarda, condução, portagens e infrações durante todo o período de posse até à assinatura do respetivo Auto de Devolução.

{{local_emissao}}, {{data}}`,
  },
];

export function getTemplateById(id?: string): LegalContractTemplate {
  return (
    LEGAL_CONTRACT_TEMPLATES.find((t) => t.id === id) ||
    LEGAL_CONTRACT_TEMPLATES[0]
  );
}

export function getDefaultTemplateForType(type: ContractType): LegalContractTemplate {
  return (
    LEGAL_CONTRACT_TEMPLATES.find((t) => t.type === type) ||
    LEGAL_CONTRACT_TEMPLATES[0]
  );
}

export function interpolateContractBody(
  templateBody: string,
  params: {
    company: CompanyConfig;
    contract: Partial<Contract>;
    vehicle?: Vehicle;
    client?: Client;
    party?: Party;
    formatMoney: (value: number) => string;
  }
): string {
  const { company, contract, vehicle, client, party, formatMoney } = params;
  const cycleLabel =
    contract.billingCycle === 'daily'
      ? 'Diário'
      : contract.billingCycle === 'weekly'
        ? 'Semanal'
        : 'Mensal';
  const kmPolicyLabel =
    contract.kmPolicy === 'unlimited'
      ? 'Quilometragem Ilimitada'
      : `Limitada (${contract.includedKm ?? company.rentalRules.includedDailyKm} km/dia · Extra ${formatMoney(contract.extraKmRate ?? company.rentalRules.extraKmRate)}/km)`;
  const extraDriverText = contract.extraDriver?.name
    ? `${contract.extraDriver.name} (NIF: ${contract.extraDriver.nif || '—'} · Carta: ${contract.extraDriver.licenseNumber || '—'})`
    : 'Não aplicável';

  const snapshot = contract.signedPartySnapshot;
  const partyFullAddress = party?.address
    ? [
        [party.address.street, party.address.number, party.address.complement].filter(Boolean).join(', '),
        [party.address.postalCode, party.address.city].filter(Boolean).join(' '),
        party.address.country && party.address.country !== 'PT' ? party.address.country : undefined,
      ]
        .filter(Boolean)
        .join(', ')
    : '';
  const liveFullAddress = client
    ? [
        [client.address, client.streetNumber, client.addressComplement].filter(Boolean).join(', '),
        [client.postalCode, client.city].filter(Boolean).join(' '),
        client.country && client.country !== 'PT' ? client.country : undefined,
      ]
        .filter(Boolean)
        .join(', ')
    : '';
  const effectiveClientName = snapshot?.name || contract.clientName || party?.name || client?.name || '—';
  const effectiveClientTaxId =
    snapshot?.taxId ||
    contract.clientTaxIdSnapshot ||
    party?.taxId ||
    client?.nif ||
    client?.cpfCnpj ||
    '—';
  const effectiveClientAddress =
    snapshot?.fullAddress ||
    contract.clientAddressSnapshot ||
    partyFullAddress ||
    liveFullAddress ||
    '—';
  const effectiveClientPhone =
    snapshot?.phone ||
    party?.phone ||
    party?.whatsapp ||
    client?.phone ||
    client?.whatsapp ||
    '—';
  const effectiveClientEmail =
    snapshot?.email || party?.email || client?.email || '—';
  const effectiveClientLicense =
    snapshot?.licenseNumber ||
    contract.primaryDriverLicense ||
    contract.responsibleDriverLicense ||
    party?.drivingLicense?.number ||
    client?.drivingLicense?.number ||
    client?.licenseNumber ||
    '—';
  const effectiveClientLicenseExpiry =
    party?.drivingLicense?.expiryDate ||
    client?.drivingLicense?.expiryDate ||
    client?.licenseExpiry ||
    '—';
  const effectiveClientIdDoc =
    party?.idDocument?.number ||
    client?.idDocument?.number ||
    '—';
  const effectiveClientNationality =
    party?.nationality || client?.nationality || '—';
  const effectiveClientBirthDate =
    party?.birthDate || client?.birthDate || '—';
  const effectiveClientIban =
    party?.iban || client?.iban || '—';
  const effectiveTvdeCert =
    contract.responsibleDriverTvdeCert ||
    party?.driverProfile?.tvdeCertificateNumber ||
    party?.tvdeProfile?.tvdeCertificateNumber ||
    client?.tvdeProfile?.tvdeCertificateNumber ||
    '—';

  const vehSnap = contract.signedVehicleSnapshot || contract.vehicleSnapshot;
  const effBrand = vehSnap?.brand || vehicle?.brand || '';
  const effModel = vehSnap?.model || vehicle?.model || '';
  const effVersion = vehSnap?.version || vehicle?.version || '';
  const effYear = vehSnap?.year || vehicle?.year;
  const effPlate = vehSnap?.plate || contract.vehiclePlate || vehicle?.plate || '—';
  const effVin = vehSnap?.vin || vehicle?.vin || '—';
  const effColor = vehSnap?.color || vehicle?.color || '—';
  const effFuelType = vehSnap?.fuelType || vehicle?.fuelType;
  const effHybridFuel = vehSnap?.hybridCombustionFuel || vehicle?.hybridCombustionFuel;
  const fuelLabels: Record<string, string> = {
    diesel: 'Gasóleo',
    petrol: 'Gasolina',
    lpg: 'GPL',
    hybrid: 'Híbrido',
    plugin_hybrid: 'Híbrido Plug-in',
    electric: 'Elétrico',
    other: 'Outro',
  };
  const effFuelLabel = effFuelType
    ? `${fuelLabels[effFuelType] || effFuelType}${
        (effFuelType === 'hybrid' || effFuelType === 'plugin_hybrid') && effHybridFuel
          ? ` (${fuelLabels[effHybridFuel] || effHybridFuel})`
          : ''
      }`
    : '—';

  const additionalDriversList = (contract.additionalDrivers || [])
    .filter((d) => d.name.trim())
    .map((d) => `${d.name}${d.taxId ? ` (NIF: ${d.taxId})` : ''}${d.licenseNumber ? ` · Carta: ${d.licenseNumber}` : ''}`);
  const combinedAdditionalDrivers =
    additionalDriversList.length > 0
      ? additionalDriversList.join('; ')
      : extraDriverText;

  const scheduleText =
    contract.paymentSchedule && contract.paymentSchedule.length > 0
      ? contract.paymentSchedule
          .map(
            (inst) =>
              `Parcela ${inst.number} (${inst.label}): ${formatMoney(inst.amount)} — Venc.: ${inst.dueDate}${
                inst.status === 'paid' ? ' [Pago]' : ''
              }`
          )
          .join(' | ')
      : contract.paymentTerms || 'Pronto pagamento na entrega';

  const startDateTimeText = contract.startDate
    ? `${contract.startDate}${contract.startTime ? ` ${contract.startTime}` : ''}`
    : '—';
  const endDateTimeText = contract.endDate
    ? `${contract.endDate}${contract.endTime ? ` ${contract.endTime}` : ''}`
    : '—';
  const initialTotalDue =
    contract.initialTotalDue !== undefined
      ? contract.initialTotalDue
      : (Number(contract.totalValue) || 0) + (Number(contract.depositAmount) || 0);
  const vehLabel =
    effBrand || effModel
      ? `${effBrand} ${effModel}${effVersion ? ` ${effVersion}` : ''}${effYear ? ` (${effYear})` : ''}`
      : effPlate;

  const fmtPtDate = (iso?: string) => {
    if (!iso || iso.length < 10) return '—';
    const [y, m, d] = iso.slice(0, 10).split('-');
    return y && m && d ? `${d}/${m}/${y}` : iso;
  };
  const returnDateText = contract.indefiniteDuration
    ? 'INDETERMINADO'
    : endDateTimeText;
  const nextClosingFormatted = fmtPtDate(contract.nextClosingDate || contract.endDate);
  const nextDueFormatted = fmtPtDate(contract.nextDueDate || contract.nextClosingDate || contract.endDate);
  const nextCycleFormatted =
    contract.nextCycleStart && contract.nextCycleEnd
      ? `${fmtPtDate(contract.nextCycleStart)} a ${fmtPtDate(contract.nextCycleEnd)}`
      : 'Renovação semanal automática (Seg a Dom)';
  const effectiveDocExpiry =
    party?.idDocument?.expiryDate || client?.idDocument?.expiryDate || '—';
  const durationClauseText = contract.indefiniteDuration
    ? 'Este contrato vigorará por tempo indeterminado com renovação semanal automática, podendo ser rescindido por qualquer das partes mediante notificação escrita com antecedência mínima de 30 dias'
    : `Este contrato vigora de ${startDateTimeText} até ${endDateTimeText}${contract.autoRenew ? ` com renovação automática a cada ${contract.autoRenewDays || 7} dias` : ''}`;

  const map: Record<string, string> = {
    numero_contrato: contract.contractNumber || 'A GERAR',
    modelo_contrato: contract.signedTemplateName || contract.templateName || 'Modelo Padrão SAF',
    versao_modelo: `v${contract.signedTemplateVersion || contract.templateVersion || 1}`,
    empresa: resolveLegalCompanyIdentity(company).legalName,
    nome_comercial: company.tradeName || 'SAF Rent a Car',
    nif_empresa: resolveLegalCompanyIdentity(company).nif || '—',
    morada_empresa: [company.address, company.postalCode, company.city].filter(Boolean).join(', ') || 'Braga, Portugal',
    telefone_empresa: company.phone || '—',
    email_empresa: company.email || '—',
    iban_empresa: company.iban || '—',
    cliente: effectiveClientName,
    nif_cliente: effectiveClientTaxId,
    morada_cliente: effectiveClientAddress,
    telefone_cliente: effectiveClientPhone,
    email_cliente: effectiveClientEmail,
    documento_cliente: effectiveClientIdDoc,
    validade_documento_cliente: effectiveDocExpiry,
    bi_cc_cliente: effectiveClientIdDoc,
    nacionalidade_cliente: effectiveClientNationality,
    data_nascimento_cliente: effectiveClientBirthDate,
    iban_cliente: effectiveClientIban,
    carta_cliente: effectiveClientLicense,
    validade_carta_cliente: effectiveClientLicenseExpiry,
    operador_contratante:
      contract.contractingOperatorName ||
      effectiveClientName,
    nif_operador:
      contract.contractingOperatorTaxId ||
      effectiveClientTaxId,
    condutor_principal:
      contract.primaryDriverName ||
      contract.responsibleDriverName ||
      effectiveClientName,
    carta_condutor_principal:
      contract.primaryDriverLicense ||
      contract.responsibleDriverLicense ||
      effectiveClientLicense,
    motorista_responsavel:
      contract.responsibleDriverName ||
      contract.primaryDriverName ||
      effectiveClientName,
    carta_motorista_responsavel:
      contract.responsibleDriverLicense ||
      contract.primaryDriverLicense ||
      effectiveClientLicense,
    certificado_tvde: effectiveTvdeCert,
    condutor_adicional: combinedAdditionalDrivers,
    condutores_adicionais: combinedAdditionalDrivers,
    viatura: vehLabel,
    marca_modelo: vehLabel,
    matricula: effPlate,
    vin: effVin,
    ano: effYear ? String(effYear) : '—',
    cor: effColor,
    combustivel: effFuelLabel,
    km_inicial: String(contract.startKm ?? vehicle?.currentKm ?? 0),
    km_final: contract.endKm !== undefined ? String(contract.endKm) : 'Por apurar',
    inicio: startDateTimeText,
    fim: returnDateText,
    retorno_texto: returnDateText,
    hora_inicio: contract.startTime || '09:00',
    hora_fim: contract.indefiniteDuration ? 'INDETERMINADO' : contract.endTime || '18:00',
    diarias: contract.indefiniteDuration ? 'Indeterminado (Ciclo Semanal)' : String(contract.dailyCount ?? 1),
    ciclo: cycleLabel,
    periodicidade_pgto: cycleLabel.toUpperCase(),
    proximo_fechamento: nextClosingFormatted,
    proximo_vencimento: nextDueFormatted,
    proximo_ciclo: nextCycleFormatted,
    cartao_frota: contract.fuelCardNumber || '—',
    cartao_eletrico: contract.electricCardNumber || '—',
    duracao_rescisao_texto: durationClauseText,
    tarifa: formatMoney(Number(contract.rateAmount) || 0),
    descontos: formatMoney(Number(contract.discountAmount) || 0),
    extras: formatMoney(Number(contract.extrasTotal) || 0),
    taxa_iva: String(contract.vatRate ?? company.taxRate ?? 23),
    iva: formatMoney(Number(contract.vatAmount) || 0),
    valor: formatMoney(Number(contract.totalValue) || 0),
    valor_locacao: formatMoney(Number(contract.totalValue) || 0),
    valor_total: formatMoney(Number(contract.totalValue) || 0),
    total_inicial: formatMoney(initialTotalDue),
    valor_pago: formatMoney(Number(contract.amountPaid) || 0),
    valor_pendente: formatMoney(Number(contract.amountPending) || 0),
    plano_pagamentos: scheduleText,
    condicoes_pagamento: contract.paymentTerms || 'Pronto pagamento na entrega',
    caucao: formatMoney(Number(contract.depositAmount) || 0),
    franquia: formatMoney(Number(contract.franchiseAmount) || 1200),
    politica_km: kmPolicyLabel,
    politica_combustivel: contract.fuelPolicy || company.rentalRules.fuelPolicy || 'Cheio / Cheio',
    local_entrega: contract.pickupLocation || company.city || 'Braga',
    local_recolha: contract.returnLocation || company.city || 'Braga',
    renovacao_automatica: contract.indefiniteDuration
      ? 'Prazo Indeterminado · Renovação Semanal Automática'
      : contract.autoRenew
        ? `Ativada (${contract.autoRenewDays || 7} dias)`
        : 'Não',
    local_emissao: company.city || 'Braga',
    data: new Date().toLocaleDateString('pt-PT'),
  };

  let out = templateBody;
  for (const [k, v] of Object.entries(map)) {
    out = out.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'gi'), v);
  }
  if (!out.includes('CLÁUSULA DE PROTEÇÃO DE DADOS (RGPD)')) {
    const parsedConsent = parseRgpdConsentFromNotes(contract.notes);
    out = `${out.trim()}\n\n${buildContractRgpdClause(company, parsedConsent)}`;
  }
  return out;
}
