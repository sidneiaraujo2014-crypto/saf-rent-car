# SAF RENT A CAR ERP 10.0 — Manual de Instalação, Atualização e Utilizador

**Entidade:** Sidnei Faria Unipessoal Lda. (`SAF Rent a Car`) — Braga, Portugal  
**Suporte Multiempresa:** Portugal (EUR / SNC / AT) e Brasil (BRL / CPF-CNPJ)

---

## 1. Requisitos do Sistema
- **Node.js 20 LTS ou 22 LTS**
- **Docker Desktop** (opcional, recomendado para alojamento dedicado com PostgreSQL 16 + armazenamento S3/MinIO)
- **Windows 10/11 / Server**, Linux ou macOS

## 2. Instalação no Windows (Automática)
1. Descompacte ou clone o projeto numa pasta dedicada (ex.: `C:\SAF-ERP`).
2. Abra o **PowerShell** na pasta do projeto e execute:
   ```powershell
   Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
   .\scripts\install-windows.ps1
   ```
3. Edite o ficheiro `.env` com a sua `GEMINI_API_KEY` e credenciais de integrações opcionais (Moloni, Cartrack, Uber, etc.).
4. Inicie o ERP:
   - **Modo Docker (PostgreSQL + MinIO):** `docker compose up -d --build`
   - **Modo Node/Firebase:** `npm start`
5. Aceda a `http://localhost:3000`.

## 3. Atualização Segura (Preservação de Dados)
- Nunca apague o ficheiro `.env` nem os volumes Docker (`saf_erp_pgdata`, `saf_erp_minio_data`, `saf_erp_uploads`, `saf_erp_backups`).
- Antes de atualizar, aceda no ERP a **Segurança & Backups → Backup Pré-Atualização** para gerar e transferir o snapshot verificado com SHA-256.
- Execute novamente `.\scripts\install-windows.ps1` ou `docker compose up -d --build`. Os registos e ficheiros existentes permanecem intactos.

## 4. Manual Rápido do Utilizador
1. **Empresa & Utilizadores:** Configure razão social, NIF/NIPC, contas bancárias, séries e permissões granulares por módulo em *Definições* e *Utilizadores*.
2. **Frota, Clientes & Contratos:** Cadastre viaturas (ficha 360º), clientes/motoristas (com OCR), e contratos. O sistema bloqueia automaticamente reservas sobrepostas e verifica apólice de seguro válida na entrega.
3. **Vistorias & Cauções:** Registe entregas/devoluções no mapa interativo com comparação IA. Cauções reembolsáveis ficam segregadas e **nunca** entram como faturação/DRE.
4. **TVDE & Acertos Semanais:** Importe extratos Uber/Bolt/Eats, PRIO/GALP e Via Verde (com deduplicação automática) e feche o acerto semanal sem descontar comissões em duplicado.
5. **Compra e Venda de Viaturas:** Controle entrada em stock, custos de preparação/legalização, retomas, propostas, prestações, garantia, IRN e integração automática no Financeiro, Faturação e SNC.
6. **SIDÃO EM AÇÃO (IA):** Coloque perguntas de gestão em linguagem natural; o assistente respeita o perfil RBAC, cita a origem dos dados e envia qualquer alteração sugerida para a fila de **Aprovações Humanas**.
7. **Portal Cliente/Motorista & Website Comercial:** Clientes e motoristas acedem apenas aos seus próprios registos. O Website Comercial inicia **desativado** para publicação externa até autorização expressa da administração.
8. **Backups & RGPD:** Crie backups completos verificados por SHA-256, restaure sem perda de integridade e execute exportação ou anonimização RGPD diretamente no módulo *Segurança & Backups*.
