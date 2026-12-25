import type { BankStatementLine, Transaction } from '../types/erp';

export interface ParsedStatementCandidate {
  bankAccountId: string;
  date: string;
  amount: number;
  type: 'credit' | 'debit';
  description: string;
  fitId?: string;
  dedupHash: string;
  sourceFormat: 'csv' | 'ofx';
  importedBatchId: string;
}

export interface BankStatementImportResult {
  format: 'csv' | 'ofx';
  totalParsed: number;
  newLines: ParsedStatementCandidate[];
  duplicatesCount: number;
  skippedInvalidCount: number;
  batchId: string;
}

export interface ReconciliationSuggestion {
  transaction: Transaction;
  score: number; // 0-100
  reasons: string[];
}

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function computeSimpleHash(input: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function buildStatementDedupHash(
  bankAccountId: string,
  date: string,
  type: 'credit' | 'debit',
  amount: number,
  description: string,
  fitId?: string
): string {
  const key = fitId
    ? `${bankAccountId}|FIT|${fitId.trim()}|${amount.toFixed(2)}`
    : `${bankAccountId}|${date}|${type}|${amount.toFixed(2)}|${normalizeToken(description).slice(0, 64)}`;
  return `h_${computeSimpleHash(key)}`;
}

function parseFlexibleDate(raw: string): string | null {
  const clean = raw.trim().replace(/['"]/g, '');
  if (!clean) return null;

  // OFX YYYYMMDD...
  const ofxMatch = clean.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ofxMatch) {
    return `${ofxMatch[1]}-${ofxMatch[2]}-${ofxMatch[3]}`;
  }

  // ISO YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }

  // PT/BR DD/MM/YYYY or DD-MM-YYYY
  const ptMatch = clean.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (ptMatch) {
    return `${ptMatch[3]}-${ptMatch[2].padStart(2, '0')}-${ptMatch[1].padStart(2, '0')}`;
  }

  return null;
}

function parseFlexibleNumber(raw: string): number | null {
  const clean = raw
    .trim()
    .replace(/['"\s€R$£]/g, '')
    .replace(/EUR|BRL|USD/gi, '');
  if (!clean) return null;

  // Determine decimal separator
  const hasComma = clean.includes(',');
  const hasDot = clean.includes('.');

  let normalized = clean;
  if (hasComma && hasDot) {
    if (clean.lastIndexOf(',') > clean.lastIndexOf('.')) {
      // European: 1.234,56
      normalized = clean.replace(/\./g, '').replace(',', '.');
    } else {
      // US: 1,234.56
      normalized = clean.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Likely decimal comma: 1234,56
    normalized = clean.replace(',', '.');
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function extractOfxTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i');
  const match = block.match(regex);
  return match ? match[1].trim() : '';
}

function parseOfxContent(
  text: string,
  bankAccountId: string,
  batchId: string
): { items: ParsedStatementCandidate[]; skipped: number } {
  const items: ParsedStatementCandidate[] = [];
  let skipped = 0;

  const blocks = text.split(/<STMTTRN>/i).slice(1);
  for (const rawBlock of blocks) {
    const block = rawBlock.split(/<\/STMTTRN>/i)[0] || rawBlock;
    const rawDate = extractOfxTag(block, 'DTPOSTED') || extractOfxTag(block, 'DTUSER');
    const rawAmt = extractOfxTag(block, 'TRNAMT');
    const fitId = extractOfxTag(block, 'FITID') || undefined;
    const name = extractOfxTag(block, 'NAME');
    const memo = extractOfxTag(block, 'MEMO');
    const trnType = extractOfxTag(block, 'TRNTYPE').toUpperCase();

    const date = parseFlexibleDate(rawDate);
    const num = parseFlexibleNumber(rawAmt);
    const description = [name, memo].filter(Boolean).join(' — ').slice(0, 220) || 'Movimento bancário OFX';

    if (!date || num === null) {
      skipped++;
      continue;
    }

    const type: 'credit' | 'debit' =
      num > 0 ? 'credit' : num < 0 ? 'debit' : trnType === 'CREDIT' || trnType === 'DEP' ? 'credit' : 'debit';
    const amount = Math.round(Math.abs(num) * 100) / 100;

    items.push({
      bankAccountId,
      date,
      amount,
      type,
      description,
      fitId: fitId ? fitId.slice(0, 100) : undefined,
      dedupHash: buildStatementDedupHash(bankAccountId, date, type, amount, description, fitId),
      sourceFormat: 'ofx',
      importedBatchId: batchId,
    });
  }

  return { items, skipped };
}

function parseCsvContent(
  text: string,
  bankAccountId: string,
  batchId: string
): { items: ParsedStatementCandidate[]; skipped: number } {
  const items: ParsedStatementCandidate[] = [];
  let skipped = 0;

  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) return { items, skipped: lines.length };

  // Auto-detect delimiter (semicolon vs comma vs tab)
  const firstLine = lines[0];
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delimiter = semiCount >= commaCount && semiCount >= tabCount ? ';' : tabCount > commaCount ? '\t' : ',';

  // Find header row (first row containing date/description/amount keywords)
  let headerIdx = 0;
  let headers = splitCsvLine(lines[0], delimiter).map(normalizeToken);

  for (let i = 0; i < Math.min(lines.length, 6); i++) {
    const cols = splitCsvLine(lines[i], delimiter).map(normalizeToken);
    if (
      cols.some((c) => /data|date|mov|valor|montante|amount|desc|credito|debito/.test(c))
    ) {
      headerIdx = i;
      headers = cols;
      break;
    }
  }

  const findCol = (patterns: RegExp[]): number =>
    headers.findIndex((h) => patterns.some((p) => p.test(h)));

  let dateIdx = findCol([/data mov/, /^data$/, /date/, /dt/, /data valor/]);
  let descIdx = findCol([/desc/, /memo/, /hist/, /movimento/, /detalhe/, /referencia/, /beneficiario/]);
  let amountIdx = findCol([/montante/, /valor/, /amount/, /import/, /quantia/]);
  const creditIdx = findCol([/credito/, /credit/, /entrada/]);
  const debitIdx = findCol([/debito/, /debit/, /saida/]);
  const refIdx = findCol([/fitid/, /id trans/, /num doc/, /ref/]);

  // Fallback column positions if headerless or unrecognized
  if (dateIdx === -1) dateIdx = 0;
  if (descIdx === -1) descIdx = headers.length > 2 ? 1 : 0;
  if (amountIdx === -1 && creditIdx === -1 && debitIdx === -1) {
    amountIdx = headers.length - 1;
  }

  for (let r = headerIdx + 1; r < lines.length; r++) {
    const cols = splitCsvLine(lines[r], delimiter);
    if (cols.length < 2) {
      skipped++;
      continue;
    }

    const rawDate = cols[dateIdx] || '';
    const date = parseFlexibleDate(rawDate);
    if (!date) {
      skipped++;
      continue;
    }

    let signedAmount: number | null = null;
    if (creditIdx !== -1 || debitIdx !== -1) {
      const creditVal = creditIdx !== -1 ? parseFlexibleNumber(cols[creditIdx] || '') : null;
      const debitVal = debitIdx !== -1 ? parseFlexibleNumber(cols[debitIdx] || '') : null;
      if (creditVal && creditVal > 0) {
        signedAmount = creditVal;
      } else if (debitVal && Math.abs(debitVal) > 0) {
        signedAmount = -Math.abs(debitVal);
      } else if (amountIdx !== -1) {
        signedAmount = parseFlexibleNumber(cols[amountIdx] || '');
      }
    } else if (amountIdx !== -1) {
      signedAmount = parseFlexibleNumber(cols[amountIdx] || '');
    }

    if (signedAmount === null || signedAmount === 0) {
      skipped++;
      continue;
    }

    const type: 'credit' | 'debit' = signedAmount >= 0 ? 'credit' : 'debit';
    const amount = Math.round(Math.abs(signedAmount) * 100) / 100;
    const description = (cols[descIdx] || 'Movimento CSV').replace(/^["']|["']$/g, '').trim().slice(0, 220) || 'Movimento CSV';
    const fitId = refIdx !== -1 && cols[refIdx] ? cols[refIdx].trim().slice(0, 100) : undefined;

    items.push({
      bankAccountId,
      date,
      amount,
      type,
      description,
      fitId,
      dedupHash: buildStatementDedupHash(bankAccountId, date, type, amount, description, fitId),
      sourceFormat: 'csv',
      importedBatchId: batchId,
    });
  }

  return { items, skipped };
}

export interface BankStatementPreviewRow {
  candidate: ParsedStatementCandidate;
  isDuplicate: boolean;
  existingLineId?: string;
  existingStatus?: BankStatementLine['status'];
  existingMatchedRef?: string;
}

export interface BankStatementPreviewResult {
  format: 'csv' | 'ofx';
  batchId: string;
  totalParsed: number;
  newLines: ParsedStatementCandidate[];
  duplicatesCount: number;
  preservedReconciledCount: number;
  skippedInvalidCount: number;
  rows: BankStatementPreviewRow[];
}

export function previewBankStatementImport(
  fileName: string,
  content: string,
  bankAccountId: string,
  existingLines: BankStatementLine[]
): BankStatementPreviewResult {
  const isOfx =
    /\.(ofx|qfx)$/i.test(fileName) ||
    /<OFX>/i.test(content) ||
    /<STMTTRN>/i.test(content);

  const batchId = `BATCH-${Date.now().toString(36).toUpperCase()}`;
  const parsed = isOfx
    ? parseOfxContent(content, bankAccountId, batchId)
    : parseCsvContent(content, bankAccountId, batchId);

  const existingByHash = new Map<string, BankStatementLine>();
  for (const line of existingLines) {
    if (line.bankAccountId === bankAccountId) {
      existingByHash.set(line.dedupHash, line);
    }
  }

  const seenInBatch = new Set<string>();
  const newLines: ParsedStatementCandidate[] = [];
  const rows: BankStatementPreviewRow[] = [];
  let duplicatesCount = 0;
  let preservedReconciledCount = 0;

  for (const item of parsed.items) {
    const existing = existingByHash.get(item.dedupHash);
    if (existing || seenInBatch.has(item.dedupHash)) {
      duplicatesCount++;
      if (existing?.status === 'matched') {
        preservedReconciledCount++;
      }
      rows.push({
        candidate: item,
        isDuplicate: true,
        existingLineId: existing?.id,
        existingStatus: existing?.status,
        existingMatchedRef: existing?.matchedTransactionRef || existing?.matchedTransactionRefs?.join(', '),
      });
      continue;
    }
    seenInBatch.add(item.dedupHash);
    newLines.push(item);
    rows.push({
      candidate: item,
      isDuplicate: false,
    });
  }

  return {
    format: isOfx ? 'ofx' : 'csv',
    batchId,
    totalParsed: parsed.items.length,
    newLines,
    duplicatesCount,
    preservedReconciledCount,
    skippedInvalidCount: parsed.skipped,
    rows,
  };
}

export function parseBankStatementFile(
  fileName: string,
  content: string,
  bankAccountId: string,
  existingHashes: Set<string>
): BankStatementImportResult {
  const isOfx =
    /\.(ofx|qfx)$/i.test(fileName) ||
    /<OFX>/i.test(content) ||
    /<STMTTRN>/i.test(content);

  const batchId = `BATCH-${Date.now().toString(36).toUpperCase()}`;
  const parsed = isOfx
    ? parseOfxContent(content, bankAccountId, batchId)
    : parseCsvContent(content, bankAccountId, batchId);

  const seenInBatch = new Set<string>();
  const newLines: ParsedStatementCandidate[] = [];
  let duplicatesCount = 0;

  for (const item of parsed.items) {
    if (existingHashes.has(item.dedupHash) || seenInBatch.has(item.dedupHash)) {
      duplicatesCount++;
      continue;
    }
    seenInBatch.add(item.dedupHash);
    newLines.push(item);
  }

  return {
    format: isOfx ? 'ofx' : 'csv',
    totalParsed: parsed.items.length,
    newLines,
    duplicatesCount,
    skippedInvalidCount: parsed.skipped,
    batchId,
  };
}

export interface LineMatchAnalysis {
  suggestions: ReconciliationSuggestion[];
  ambiguous: boolean;
  requiresReview: boolean;
  reviewReason?: string;
}

export function analyzeMatchesForLine(
  line: BankStatementLine,
  transactions: Transaction[]
): LineMatchAnalysis {
  const suggestions = suggestMatchesForLine(line, transactions);
  const strongMatches = suggestions.filter((s) => s.score >= 60);
  const ambiguous = strongMatches.length > 1;
  return {
    suggestions,
    ambiguous,
    requiresReview: ambiguous,
    reviewReason: ambiguous
      ? `Foram encontradas ${strongMatches.length} correspondências possíveis. Requer revisão manual antes de conciliar.`
      : undefined,
  };
}

export interface MultiReconciliationEvaluation {
  valid: boolean;
  error?: string;
  mode: 'one_to_one' | 'one_to_many' | 'many_to_one';
  statementTotal: number;
  transactionsTotal: number;
  divergenceAmount: number;
  hasDivergence: boolean;
  allocations: Array<{ transactionId: string; reference: string; amount: number }>;
}

/**
 * Evaluates 1-to-1, 1-to-many (1 bank line -> multiple AR/AP entries),
 * and many-to-1 (multiple bank lines -> 1 AR/AP entry) reconciliations.
 */
export function evaluateMultiReconciliation(params: {
  statementLines: BankStatementLine[];
  transactions: Transaction[];
}): MultiReconciliationEvaluation {
  const { statementLines, transactions } = params;
  if (statementLines.length === 0 || transactions.length === 0) {
    return {
      valid: false,
      error: 'Selecione pelo menos uma linha de extrato e um lançamento financeiro.',
      mode: 'one_to_one',
      statementTotal: 0,
      transactionsTotal: 0,
      divergenceAmount: 0,
      hasDivergence: false,
      allocations: [],
    };
  }

  if (statementLines.length > 1 && transactions.length > 1) {
    return {
      valid: false,
      error: 'A conciliação suporta 1 linha para vários lançamentos (1:N) ou várias linhas para 1 lançamento (N:1).',
      mode: 'one_to_many',
      statementTotal: 0,
      transactionsTotal: 0,
      divergenceAmount: 0,
      hasDivergence: false,
      allocations: [],
    };
  }

  const firstType = statementLines[0].type;
  if (statementLines.some((l) => l.type !== firstType)) {
    return {
      valid: false,
      error: 'Todas as linhas de extrato selecionadas devem ter o mesmo sentido (crédito ou débito).',
      mode: 'many_to_one',
      statementTotal: 0,
      transactionsTotal: 0,
      divergenceAmount: 0,
      hasDivergence: false,
      allocations: [],
    };
  }

  const expectedTxType = firstType === 'credit' ? 'income' : 'expense';
  if (transactions.some((t) => t.type !== expectedTxType)) {
    return {
      valid: false,
      error: 'O tipo dos lançamentos selecionados não corresponde ao sentido (crédito/débito) do extrato.',
      mode: statementLines.length > 1 ? 'many_to_one' : 'one_to_many',
      statementTotal: 0,
      transactionsTotal: 0,
      divergenceAmount: 0,
      hasDivergence: false,
      allocations: [],
    };
  }

  const round2 = (v: number) => Math.round(v * 100) / 100;
  const statementTotal = round2(statementLines.reduce((s, l) => s + l.amount, 0));

  const txTargets = transactions.map((tx) => {
    const netTotal = round2(Math.max(0, tx.amount + (tx.interestAmount || 0) - (tx.discountAmount || 0)));
    const remaining = round2(Math.max(0, netTotal - (tx.paidAmount || 0)));
    const targetAmt = tx.status === 'paid' ? netTotal : remaining > 0 ? remaining : netTotal;
    return { tx, targetAmt };
  });

  const transactionsTotal = round2(txTargets.reduce((s, t) => s + t.targetAmt, 0));
  const divergenceAmount = round2(statementTotal - transactionsTotal);
  const mode: MultiReconciliationEvaluation['mode'] =
    statementLines.length > 1
      ? 'many_to_one'
      : transactions.length > 1
        ? 'one_to_many'
        : 'one_to_one';

  const allocations = txTargets.map(({ tx, targetAmt }) => ({
    transactionId: tx.id,
    reference: tx.reference,
    amount: mode === 'many_to_one' ? Math.min(statementTotal, targetAmt) : targetAmt,
  }));

  return {
    valid: true,
    mode,
    statementTotal,
    transactionsTotal,
    divergenceAmount,
    hasDivergence: Math.abs(divergenceAmount) > 0.01,
    allocations,
  };
}

export function suggestMatchesForLine(
  line: BankStatementLine,
  transactions: Transaction[]
): ReconciliationSuggestion[] {
  const expectedType: 'income' | 'expense' = line.type === 'credit' ? 'income' : 'expense';
  const lineTokens = normalizeToken(line.description)
    .split(' ')
    .filter((tok) => tok.length >= 3);
  const lineDateMs = new Date(`${line.date}T00:00:00`).getTime();

  const candidates: ReconciliationSuggestion[] = [];

  for (const tx of transactions) {
    if (tx.status === 'cancelled' || tx.reconciled) continue;
    if (tx.type !== expectedType) continue;

    let score = 0;
    const reasons: string[] = [];

    // 1. Amount matching (up to 55 pts)
    const txNetTotal = Math.max(0, tx.amount + (tx.interestAmount || 0) - (tx.discountAmount || 0));
    const txRemaining = Math.max(0, txNetTotal - (tx.paidAmount || 0));
    const diffExact = Math.abs(tx.amount - line.amount);
    const diffNet = Math.abs(txNetTotal - line.amount);
    const diffRem = Math.abs(txRemaining - line.amount);
    const bestDiff = Math.min(diffExact, diffNet, diffRem);

    if (bestDiff <= 0.02) {
      score += 55;
      reasons.push('Valor exato');
    } else if (bestDiff <= 1.0) {
      score += 38;
      reasons.push('Valor muito próximo');
    } else if (line.amount > 0 && bestDiff / line.amount <= 0.03) {
      score += 24;
      reasons.push('Diferença inferior a 3%');
    } else {
      continue; // Don't suggest unrelated amounts
    }

    // 2. Date proximity (up to 25 pts)
    const txRefDate = tx.paidDate || tx.date || tx.dueDate;
    const txDateMs = new Date(`${txRefDate}T00:00:00`).getTime();
    if (!Number.isNaN(lineDateMs) && !Number.isNaN(txDateMs)) {
      const daysDiff = Math.abs(Math.round((lineDateMs - txDateMs) / 86400000));
      if (daysDiff === 0) {
        score += 25;
        reasons.push('Mesma data');
      } else if (daysDiff <= 3) {
        score += 20;
        reasons.push(`Data próxima (${daysDiff}d)`);
      } else if (daysDiff <= 7) {
        score += 12;
        reasons.push(`Na mesma semana (${daysDiff}d)`);
      } else if (daysDiff <= 15) {
        score += 5;
      }
    }

    // 3. Account match (up to 10 pts)
    if (tx.bankAccountId && tx.bankAccountId === line.bankAccountId) {
      score += 10;
      reasons.push('Mesma conta');
    }

    // 4. Text / Entity overlap (up to 20 pts, capped at 100 total)
    const txHaystack = normalizeToken(
      [
        tx.reference,
        tx.invoiceNumber,
        tx.contractNumber,
        tx.clientName,
        tx.supplierName,
        tx.driverName,
        tx.vehiclePlate,
        tx.description,
      ]
        .filter(Boolean)
        .join(' ')
    );

    let matchedWords = 0;
    for (const tok of lineTokens) {
      if (txHaystack.includes(tok)) matchedWords++;
    }
    if (matchedWords >= 2) {
      score += 20;
      reasons.push('Referência/Entidade coincidente');
    } else if (matchedWords === 1) {
      score += 10;
      reasons.push('Descrição parcialmente coincidente');
    }

    const finalScore = Math.min(100, score);
    if (finalScore >= 40) {
      candidates.push({ transaction: tx, score: finalScore, reasons });
    }
  }

  return candidates.sort((a, b) => b.score - a.score).slice(0, 5);
}
