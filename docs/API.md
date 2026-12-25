# SAF RENT A CAR ERP 10.0 — Documentação da API REST

Todas as rotas sob `/api/*` (exceto `/api/health`) exigem autenticação obrigatória via cabeçalho:

```http
Authorization: Bearer <FIREBASE_ID_TOKEN_RS256>
Content-Type: application/json
```

O servidor valida assinatura criptográfica RS256, audiência, expiração e aplica a matriz RBAC (`src/lib/rbac.ts`).

---

## 1. Saúde & Segurança / RBAC / 2FA

| Método | Endpoint | Descrição |
|---|---|---|
| `GET` | `/api/health` | Estado do serviço API e timestamp ISO |
| `POST` | `/api/rbac/authorize` | Validação RBAC completa por perfil, módulo, permissão, empresa e filial (`200` / `403`) |
| `POST` | `/api/security/verify-rbac` | Guarda RBAC do servidor usada para verificação de bloqueio de perfis apenas visualização (`200` / `403`) |
| `POST` | `/api/auth/2fa/setup` | Gera segredo Base32 RFC 6238 TOTP, URL `otpauth://` e 6 códigos de recuperação |
| `POST` | `/api/auth/2fa/verify` | Valida código TOTP de 6 dígitos (janela ±30s) ou código de recuperação |

## 2. Inteligência Artificial SAF — SIDÃO EM AÇÃO (Secção 23)

| Método | Endpoint | Descrição |
|---|---|---|
| `POST` | `/api/ai/sidao` | Assistente executivo via Gemini (`gemini-4-hydrogen`) no servidor. Filtra contexto financeiro conforme RBAC do utilizador, devolve `answer`, `dataSources[]`, `alerts[]` e `suggestedAction` (sujeito a aprovação humana). |
| `POST` | `/api/ai/analyze-document` | Leitura multimodal (PDF/JPG/PNG/WebP) de faturas e documentos com sugestão de conta contabilística SNC e centro de custo. |

## 3. OCR, Vistorias IA & Consultas Autorizadas

| Método | Endpoint | Descrição |
|---|---|---|
| `POST` | `/api/ocr/extract` | Extração OCR de CC, Carta de Condução, Certificado TVDE e Registo Criminal |
| `POST` | `/api/inspections/compare-ai` | Comparação visual IA entre fotografias de vistoria de entrega e devolução (sugestões sujeitas a confirmação humana) |
| `POST` | `/api/lookup/authorized` | Consultas oficiais autorizadas (`br_cnpj`, `br_cep`, `pt_cp`) com proteção SSRF |
| `GET` | `/api/vehicles/integrations/status` | Estado de conectores externos de viaturas (vPIC VIN, Matrícula, Cartrack, Drive360, TecDoc) |
| `POST` | `/api/vehicles/lookup` | Consulta técnica por VIN ou parceiro autorizado credenciado |

## 4. Faturação Certificada PT & Integrações Inteligentes

| Método | Endpoint | Descrição |
|---|---|---|
| `GET` | `/api/invoicing/providers/status` | Estado dos conectores Moloni, InvoiceXpress, Vendus e Jasmin (Modo Testes vs Certificado) |
| `POST` | `/api/invoicing/dispatch` | Emissão de documento fiscal via conector certificado quando credenciado |
| `GET` | `/api/integrations/status` | Estado das integrações Uber, Bolt, Uber Eats, PRIO, GALP, Via Verde e Cartrack |
| `POST` | `/api/integrations/sync` | Sincronização direta via API oficial autorizada quando credenciada |
| `POST` | `/api/integrations/parse-pdf` | Extração estruturada de extratos PDF das plataformas |
| `POST` | `/api/analytics/forecast` | Projeção de fluxo de caixa 30 / 60 / 90 dias protegida por `view_financials` |
