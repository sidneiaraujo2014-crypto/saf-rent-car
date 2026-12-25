import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Car,
  CheckCircle2,
  CreditCard,
  FileSpreadsheet,
  FileUp,
  Play,
  RefreshCw,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { formatCurrency } from '../i18n/translations';
import {
  ANALYZED_REAL_CSV_SOURCES,
  ExtractedDriverCandidate,
  RealIntegrationBundleAnalysis,
  analyzeRealIntegrationFiles,
  areNamesUnambiguousMatch,
  normalizePersonName,
} from '../lib/realIntegrationParser';
import { createDefaultPortugalCompany } from '../lib/companyDefaults';
import { formatSaveError } from '../lib/firebase';

interface RealCsvOnboardingPanelProps {
  onImportDone?: () => void;
}

type CompanyFilterScope = 'all' | 'sidnei' | 'christianny';

export const RealCsvOnboardingPanel: React.FC<RealCsvOnboardingPanelProps> = ({ onImportDone }) => {
  const {
    companies,
    activeCompany,
    setActiveCompanyId,
    user,
    saveParty,
    saveVehicle,
    saveFleetCardAssignment,
    saveCompany,
    importIntegrationBatch,
    getAuthorizedCompanyRecords,
    contracts,
    language,
    companySettings,
    canWrite,
    hasPermission,
  } = useErp();

  const cur = companySettings.currency || 'EUR';
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loadingFiles, setLoadingFiles] = useState(false);
  const [loadedFiles, setLoadedFiles] = useState<
    Array<{ fileName: string; csvText: string; platformHint?: 'uber' | 'bolt' | 'prio_electric' }>
  >([]);
  const [companyScope, setCompanyScope] = useState<CompanyFilterScope>('all');
  // Fleet electric/fuel cards are attached to the DRIVER / CONTRACT (not by vehicle plate)
  const [selectedDriverByCard, setSelectedDriverByCard] = useState<Record<string, string>>({});
  const [selectedCardCodes, setSelectedCardCodes] = useState<Set<string>>(new Set());
  const [selectedDriverKeys, setSelectedDriverKeys] = useState<Set<string>>(new Set());
  const [selectedPlatforms, setSelectedPlatforms] = useState<{
    uber: boolean;
    bolt: boolean;
    prio_electric: boolean;
  }>({ uber: true, bolt: true, prio_electric: true });
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [progressText, setProgressText] = useState<string>('');
  const [resultBanner, setResultBanner] = useState<{
    type: 'ok' | 'warn' | 'err';
    text: string;
    sidneiId?: string;
    christiannyId?: string;
  } | null>(null);

  const allowCadastros =
    canWrite &&
    (hasPermission('parties', 'create') ||
      hasPermission('clients', 'create') ||
      hasPermission('vehicles', 'create'));
  const allowImport = canWrite && (hasPermission('integrations', 'import') || hasPermission('integrations', 'create'));

  // Resolve target company IDs cleanly (strict separation between Sidnei Faria Lda. and Christianny Carvalho Lda.)
  const sidneiCompany = useMemo(
    () =>
      companies.find(
        (c) =>
          c.id === 'comp_saf_pt' ||
          c.companyName.toUpperCase().includes('SIDNEI') ||
          c.tradeName.toUpperCase().includes('SAF')
      ) || activeCompany,
    [companies, activeCompany]
  );

  const christiannyCompany = useMemo(
    () =>
      companies.find(
        (c) =>
          c.id === 'comp_christianny_pt' ||
          c.companyName.toUpperCase().includes('CHRISTIANNY') ||
          c.tradeName.toUpperCase().includes('CHRISTIANNY')
      ),
    [companies]
  );

  const sidneiCompanyId = sidneiCompany?.id || 'comp_saf_pt';
  const christiannyCompanyId = christiannyCompany?.id || 'comp_christianny_pt';

  const resolveCompanyIdForKey = (key: 'sidnei' | 'christianny' | 'other'): string => {
    if (key === 'christianny') return christiannyCompanyId;
    if (key === 'sidnei') return sidneiCompanyId;
    return activeCompany.id;
  };

  const loadBundledRealCsvs = async () => {
    setLoadingFiles(true);
    setResultBanner(null);
    try {
      const results = await Promise.all(
        ANALYZED_REAL_CSV_SOURCES.map(async (src) => {
          const resp = await fetch(src.publicUrl);
          if (!resp.ok) {
            throw new Error(`Não foi possível carregar ${src.fileName} (HTTP ${resp.status}).`);
          }
          const csvText = await resp.text();
          return {
            fileName: src.fileName,
            csvText,
            platformHint: src.platform,
          };
        })
      );
      setLoadedFiles(results);
    } catch (err) {
      setResultBanner({
        type: 'err',
        text: formatSaveError(err, 'Erro ao carregar os 6 ficheiros CSV analisados.'),
      });
    } finally {
      setLoadingFiles(false);
    }
  };

  useEffect(() => {
    loadBundledRealCsvs();
  }, []);

  const handleUploadCustomCsvs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    setLoadingFiles(true);
    setResultBanner(null);
    try {
      const items: Array<{ fileName: string; csvText: string }> = [];
      for (let i = 0; i < fileList.length; i++) {
        const f = fileList[i];
        const text = await f.text();
        items.push({ fileName: f.name, csvText: text });
      }
      setLoadedFiles(items);
      setResultBanner({
        type: 'ok',
        text: `${items.length} ficheiro(s) CSV carregado(s) e analisado(s) com separação automática por empresa.`,
      });
    } catch (err) {
      setResultBanner({ type: 'err', text: formatSaveError(err, 'Erro ao ler ficheiros CSV.') });
    } finally {
      setLoadingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const rawAnalysis: RealIntegrationBundleAnalysis | null = useMemo(() => {
    if (loadedFiles.length === 0) return null;
    return analyzeRealIntegrationFiles(loadedFiles);
  }, [loadedFiles]);

  // Apply optional company scope + optional Antonio Filho/Lima merge
  const scopedData = useMemo(() => {
    if (!rawAnalysis) return null;

    let drivers: ExtractedDriverCandidate[] = rawAnalysis.drivers
      .filter((d) => companyScope === 'all' || d.companyKey === companyScope)
      .map((d) => ({ ...d, sources: [...d.sources] }));

    const cards = rawAnalysis.cards.filter((c) => companyScope === 'all' || c.companyKey === companyScope);
    const vehiclesFromCsv = rawAnalysis.vehicles.filter(
      (v) => companyScope === 'all' || v.companyKey === companyScope
    );

    const getRecCompanyKey = (lbl?: string): 'sidnei' | 'christianny' | 'other' => {
      const up = (lbl || '').toUpperCase();
      if (up.includes('CHRISTIANNY')) return 'christianny';
      if (up.includes('SIDNEI')) return 'sidnei';
      return 'other';
    };

    const filterRecs = <T extends { companyAccountLabel?: string }>(arr: T[]) => {
      if (companyScope === 'all') return arr;
      return arr.filter((r) => getRecCompanyKey(r.companyAccountLabel) === companyScope);
    };

    const uberRecs = filterRecs(rawAnalysis.recordsByPlatform.uber);
    const boltRecs = filterRecs(rawAnalysis.recordsByPlatform.bolt);
    const prioRecs = filterRecs(rawAnalysis.recordsByPlatform.prio_electric);

    return {
      drivers,
      cards,
      vehicles: vehiclesFromCsv,
      transfers: rawAnalysis.companyTransferRows.filter((t) => {
        if (companyScope === 'all') return true;
        return getRecCompanyKey(t.companyLabel) === companyScope;
      }),
      possibleMergeHints: rawAnalysis.possibleMergeHints,
      uberRecs,
      boltRecs,
      prioRecs,
      getRecCompanyKey,
    };
  }, [rawAnalysis, companyScope]);

  // Auto-select all detected cards & drivers whenever scope or loaded files change
  const scopedCardsSignature = scopedData ? scopedData.cards.map((c) => c.cardCode).join('|') : '';
  const scopedDriversSignature = scopedData ? scopedData.drivers.map((d) => d.key).join('|') : '';

  useEffect(() => {
    if (!scopedData) {
      setSelectedCardCodes(new Set());
      return;
    }
    setSelectedCardCodes(new Set(scopedData.cards.map((c) => c.cardCode)));
  }, [scopedCardsSignature]);

  useEffect(() => {
    if (!scopedData) {
      setSelectedDriverKeys(new Set());
      return;
    }
    setSelectedDriverKeys(new Set(scopedData.drivers.map((d) => d.key)));
  }, [scopedDriversSignature]);

  const toggleCardSelection = (cardCode: string) => {
    setSelectedCardCodes((prev) => {
      const next = new Set(prev);
      if (next.has(cardCode)) next.delete(cardCode);
      else next.add(cardCode);
      return next;
    });
  };

  const toggleDriverSelection = (driverKey: string) => {
    setSelectedDriverKeys((prev) => {
      const next = new Set(prev);
      if (next.has(driverKey)) next.delete(driverKey);
      else next.add(driverKey);
      return next;
    });
  };

  const selectAllEverything = () => {
    if (!scopedData) return;
    setSelectedCardCodes(new Set(scopedData.cards.map((c) => c.cardCode)));
    setSelectedDriverKeys(new Set(scopedData.drivers.map((d) => d.key)));
    setSelectedPlatforms({ uber: true, bolt: true, prio_electric: true });
  };

  const deselectAllEverything = () => {
    setSelectedCardCodes(new Set());
    setSelectedDriverKeys(new Set());
    setSelectedPlatforms({ uber: false, bolt: false, prio_electric: false });
  };

  const selectedDriversList = useMemo(
    () => (scopedData ? scopedData.drivers.filter((d) => selectedDriverKeys.has(d.key)) : []),
    [scopedData, selectedDriverKeys]
  );

  const selectedCardsList = useMemo(
    () => (scopedData ? scopedData.cards.filter((c) => selectedCardCodes.has(c.cardCode)) : []),
    [scopedData, selectedCardCodes]
  );

  const selectedMovementsCount = useMemo(() => {
    if (!scopedData) return 0;
    return (
      (selectedPlatforms.uber ? scopedData.uberRecs.length : 0) +
      (selectedPlatforms.bolt ? scopedData.boltRecs.length : 0) +
      (selectedPlatforms.prio_electric ? scopedData.prioRecs.length : 0)
    );
  }, [scopedData, selectedPlatforms]);

  const normPlate = (p?: string) => (p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

  const findExistingDriverInCompany = (cand: ExtractedDriverCandidate, targetCompanyId: string) => {
    const rec = getAuthorizedCompanyRecords(targetCompanyId);
    const uCode = (cand.uberCode || '').toLowerCase();
    const bCode = (cand.boltCode || '').toLowerCase();
    const mail = (cand.email || '').toLowerCase();

    const matchedClient = rec.clients.find((c) => {
      if (uCode && c.tvdeProfile?.uberCode?.toLowerCase() === uCode) return true;
      if (bCode && c.tvdeProfile?.boltCode?.toLowerCase() === bCode) return true;
      if (mail && c.email?.toLowerCase() === mail) return true;
      return areNamesUnambiguousMatch(c.name, cand.fullName);
    });

    const matchedParty = rec.parties.find((p) => {
      if (matchedClient && (p.linkedClientId === matchedClient.id || p.id === matchedClient.partyId)) return true;
      if (uCode && (p.driverProfile?.uberCode?.toLowerCase() === uCode || p.tvdeProfile?.uberCode?.toLowerCase() === uCode)) return true;
      if (bCode && (p.driverProfile?.boltCode?.toLowerCase() === bCode || p.tvdeProfile?.boltCode?.toLowerCase() === bCode)) return true;
      if (mail && p.email?.toLowerCase() === mail) return true;
      return areNamesUnambiguousMatch(p.name, cand.fullName);
    });

    return { matchedClient, matchedParty };
  };

  /**
   * Ensures both companies exist when separating Sidnei Faria Unipessoal Lda. and Christianny Carvalho Unipessoal Lda.
   */
  const ensureSeparatedCompaniesExist = async (): Promise<{
    sidneiId: string;
    christiannyId: string;
    createdChristianny: boolean;
  }> => {
    let createdChristianny = false;
    let resolvedChrisId = christiannyCompany?.id || 'comp_christianny_pt';

    const needsChristianny =
      companyScope === 'all' ||
      companyScope === 'christianny' ||
      Boolean(scopedData?.drivers.some((d) => d.companyKey === 'christianny'));

    if (needsChristianny && !christiannyCompany && user?.uid) {
      setProgressText('A criar empresa separada: Christianny Carvalho Unipessoal Lda....');
      const base = createDefaultPortugalCompany(user.uid, 'comp_christianny_pt');
      resolvedChrisId = await saveCompany(
        {
          ...base,
          companyName: 'Christianny Carvalho Unipessoal Lda.',
          tradeName: 'Christianny Carvalho TVDE',
          taxId: '519162590',
          email: 'christianny@safrentacar.pt',
          autoNumbering: {
            ...base.autoNumbering,
            contractPrefix: 'CHR-PT',
            transactionPrefix: 'FT-CHR',
          },
          branches: [
            {
              id: 'br_chris_braga',
              companyId: 'comp_christianny_pt',
              name: 'Sede — Braga',
              code: 'CHR-01',
              city: 'Braga',
              address: 'Braga, Portugal',
              postalCode: '4700-000',
              phone: '',
              email: 'christianny@safrentacar.pt',
              status: 'active',
              active: true,
            },
          ],
        },
        undefined
      );
      createdChristianny = true;
    }

    return {
      sidneiId: sidneiCompanyId,
      christiannyId: resolvedChrisId,
      createdChristianny,
    };
  };

  const handleCreateChristiannyCompanyOnly = async () => {
    setRunningAction('company');
    setResultBanner(null);
    try {
      const { christiannyId, createdChristianny } = await ensureSeparatedCompaniesExist();
      setResultBanner({
        type: 'ok',
        text: createdChristianny
          ? 'Empresa "Christianny Carvalho Unipessoal Lda." criada com sede própria em Braga e separação total da Sidnei Faria Unipessoal Lda.'
          : 'A empresa "Christianny Carvalho Unipessoal Lda." já existe e está pronta.',
        sidneiId: sidneiCompanyId,
        christiannyId,
      });
    } catch (err) {
      setResultBanner({
        type: 'err',
        text: formatSaveError(err, 'Erro ao criar a empresa Christianny Carvalho Unipessoal Lda.'),
      });
    } finally {
      setRunningAction(null);
      setProgressText('');
    }
  };

  const executeCadastros = async (companyIds: { sidneiId: string; christiannyId: string }) => {
    if (!scopedData) {
      return {
        sidneiDrivers: 0,
        chrisDrivers: 0,
        driversUpdated: 0,
        vehiclesCreated: 0,
        vehiclesSkipped: 0,
        cardsCreated: 0,
        cardsSkipped: 0,
      };
    }

    const pickTargetId = (k: 'sidnei' | 'christianny' | 'other') =>
      k === 'christianny' ? companyIds.christiannyId : k === 'sidnei' ? companyIds.sidneiId : activeCompany.id;

    let sidneiDrivers = 0;
    let chrisDrivers = 0;
    let driversUpdated = 0;
    let vehiclesCreated = 0;
    let vehiclesSkipped = 0;
    let cardsCreated = 0;
    let cardsSkipped = 0;

    // 1. Register / enrich ONLY selected TVDE drivers strictly under each company's own companyId
    const driversToProcess = scopedData.drivers.filter((d) => selectedDriverKeys.has(d.key));
    for (let i = 0; i < driversToProcess.length; i++) {
      const cand = driversToProcess[i];
      const targetCompanyId = pickTargetId(cand.companyKey);
      setProgressText(
        `[${cand.companyKey === 'christianny' ? 'Christianny' : 'Sidnei'}] Motorista ${i + 1}/${driversToProcess.length}: ${cand.fullName}...`
      );
      const { matchedClient, matchedParty } = findExistingDriverInCompany(cand, targetCompanyId);

      const existingDriverProfile = matchedParty?.driverProfile || matchedClient?.tvdeProfile || {};
      const nextUberCode = cand.uberCode || existingDriverProfile.uberCode;
      const nextBoltCode = cand.boltCode || existingDriverProfile.boltCode;

      const needsUpdate =
        !matchedParty ||
        (cand.uberCode && existingDriverProfile.uberCode !== cand.uberCode) ||
        (cand.boltCode && existingDriverProfile.boltCode !== cand.boltCode) ||
        (cand.email && !matchedParty.email) ||
        (cand.phone && !matchedParty.phone);

      if (!needsUpdate) {
        continue;
      }

      const profiles = matchedParty
        ? Array.from(new Set([...matchedParty.profiles, 'driver' as const]))
        : (['driver'] as ('client' | 'supplier' | 'driver')[]);

      await saveParty(
        {
          companyId: targetCompanyId,
          entityType: 'individual',
          profiles,
          name: matchedParty?.name || cand.fullName,
          taxId: matchedParty?.taxId || '',
          address: matchedParty?.address || {
            street: '',
            postalCode: '',
            city: 'Braga',
            country: 'PT',
          },
          phone: matchedParty?.phone || cand.phone || '',
          whatsapp: matchedParty?.whatsapp || cand.phone || '',
          email: matchedParty?.email || cand.email || '',
          employerCompanyName: matchedParty?.employerCompanyName || cand.companyName,
          linkedClientId: matchedParty?.linkedClientId || matchedClient?.id,
          linkedSupplierId: matchedParty?.linkedSupplierId,
          driverProfile: {
            ...existingDriverProfile,
            uberCode: nextUberCode,
            boltCode: nextBoltCode,
            uberDriverId: nextUberCode,
            boltDriverId: nextBoltCode,
            billingModel: existingDriverProfile.billingModel || 'rent',
            platformCommissionAlreadyDeducted: existingDriverProfile.platformCommissionAlreadyDeducted ?? true,
            weeklyRent: existingDriverProfile.weeklyRent ?? 0,
            companyPct: existingDriverProfile.companyPct ?? 0,
            commissionPct: existingDriverProfile.commissionPct ?? 100,
          },
          status: matchedParty?.status || 'active',
          notes:
            matchedParty?.notes ||
            `Motorista TVDE cadastrado automaticamente via extratos Uber/Bolt (${cand.companyName}).`,
        },
        matchedParty && !matchedParty.id.startsWith('legacy_') ? matchedParty.id : undefined
      );

      if (matchedParty || matchedClient) {
        driversUpdated++;
      } else if (cand.companyKey === 'christianny') {
        chrisDrivers++;
      } else {
        sidneiDrivers++;
      }
    }

    // 2. Register ONLY selected PRIO Electric Fleet Cards bound to the DRIVER / CONTRACT (never creating vehicles by plate)
    const existingCardByKey = new Map<string, string>();
    for (const cid of [companyIds.sidneiId, companyIds.christiannyId]) {
      const rec = getAuthorizedCompanyRecords(cid);
      for (const fc of rec.fleetCardAssignments) {
        existingCardByKey.set(
          `${cid}:${fc.provider}:${fc.cardOrIdentifier.trim().toLowerCase()}`,
          fc.id
        );
      }
    }

    const selectedCardsSet = selectedCardCodes;
    const cardsToProcess = scopedData.cards.filter((c) => selectedCardsSet.has(c.cardCode));
    for (let i = 0; i < cardsToProcess.length; i++) {
      const card = cardsToProcess[i];
      const targetCompanyId = pickTargetId(card.companyKey);
      const key = `${targetCompanyId}:${card.provider}:${card.cardCode.trim().toLowerCase()}`;
      const existingCardId = existingCardByKey.get(key);

      // Resolve selected driver & active contract in target company
      const rec = getAuthorizedCompanyRecords(targetCompanyId);
      const chosenDriverRef = (selectedDriverByCard[card.cardCode] || '').trim();
      let resolvedDriverId: string | undefined;
      let resolvedDriverName: string | undefined;
      let resolvedContractId: string | undefined;
      let resolvedContractNumber: string | undefined;

      if (chosenDriverRef.startsWith('client:')) {
        const cidRef = chosenDriverRef.slice('client:'.length);
        const foundCli = rec.clients.find((c) => c.id === cidRef);
        if (foundCli) {
          resolvedDriverId = foundCli.id;
          resolvedDriverName = foundCli.name;
        }
      } else if (chosenDriverRef.startsWith('cand:')) {
        const candKey = chosenDriverRef.slice('cand:'.length);
        const cand = scopedData.drivers.find((d) => d.key === candKey);
        if (cand) {
          const found = findExistingDriverInCompany(cand, targetCompanyId);
          resolvedDriverId = found.matchedClient?.id || found.matchedParty?.linkedClientId;
          resolvedDriverName = found.matchedClient?.name || found.matchedParty?.name || cand.fullName;
        }
      }

      if (resolvedDriverId) {
        const activeCt = contracts.find(
          (ct) =>
            !ct.deletedAt &&
            (!ct.companyId || ct.companyId === targetCompanyId) &&
            ct.clientId === resolvedDriverId &&
            (ct.status === 'active' || ct.status === 'reserved')
        );
        if (activeCt) {
          resolvedContractId = activeCt.id;
          resolvedContractNumber = activeCt.contractNumber;
        }
      }

      if (existingCardId && !resolvedDriverId) {
        cardsSkipped++;
        continue;
      }

      setProgressText(`[${card.companyName}] A cadastrar cartão PRIO ${card.mobileCardLabel}...`);
      await saveFleetCardAssignment(
        {
          companyId: targetCompanyId,
          provider: 'prio_electric',
          cardOrIdentifier: card.cardCode,
          label: card.mobileCardLabel,
          vehicleId: undefined,
          vehiclePlate: undefined,
          driverId: resolvedDriverId,
          driverName: resolvedDriverName,
          contractId: resolvedContractId,
          contractNumber: resolvedContractNumber,
          startDateTime: `${card.firstDate || '2026-12-01'}T00:00`,
          active: true,
          notes: `PRIO Elétrico · ${card.mobileCardLabel} (${card.companyName})${
            resolvedDriverName
              ? ` · Motorista: ${resolvedDriverName}${resolvedContractNumber ? ` (${resolvedContractNumber})` : ''}`
              : ' · Anexar ao contrato no motorista'
          }`,
        },
        existingCardId
      );
      existingCardByKey.set(key, existingCardId || 'created');
      cardsCreated++;
    }

    return {
      sidneiDrivers,
      chrisDrivers,
      driversUpdated,
      vehiclesCreated,
      vehiclesSkipped,
      cardsCreated,
      cardsSkipped,
    };
  };

  const executeImportsByCompany = async (companyIds: { sidneiId: string; christiannyId: string }) => {
    if (!scopedData) return { imported: 0, duplicates: 0, unmatched: 0 };
    let imported = 0;
    let duplicates = 0;
    let unmatched = 0;

    const buckets: Array<{ key: 'sidnei' | 'christianny'; companyId: string; label: string }> = [
      { key: 'sidnei', companyId: companyIds.sidneiId, label: 'Sidnei Faria Unipessoal Lda.' },
      { key: 'christianny', companyId: companyIds.christiannyId, label: 'Christianny Carvalho Unipessoal Lda.' },
    ];

    for (const bucket of buckets) {
      const uRows = selectedPlatforms.uber
        ? scopedData.uberRecs.filter(
            (r) => scopedData.getRecCompanyKey(r.companyAccountLabel) === bucket.key
          )
        : [];
      const bRows = selectedPlatforms.bolt
        ? scopedData.boltRecs.filter(
            (r) => scopedData.getRecCompanyKey(r.companyAccountLabel) === bucket.key
          )
        : [];
      const pRows = selectedPlatforms.prio_electric
        ? scopedData.prioRecs.filter(
            (r) =>
              scopedData.getRecCompanyKey(r.companyAccountLabel) === bucket.key &&
              (!r.cardOrIdentifier || selectedCardCodes.has(r.cardOrIdentifier))
          )
        : [];

      if (uRows.length > 0) {
        setProgressText(`[${bucket.label}] A importar ${uRows.length} movimentos Uber...`);
        const r = await importIntegrationBatch({
          platform: 'uber',
          sourceType: 'csv',
          fileName: `Uber_${bucket.key}_07_14_Dez_2026.csv`,
          companyAccountLabel: bucket.label,
          targetCompanyId: bucket.companyId,
          rows: uRows,
        });
        imported += r.importedCount;
        duplicates += r.duplicateCount;
        unmatched += r.unmatchedCount;
      }

      if (bRows.length > 0) {
        setProgressText(`[${bucket.label}] A importar ${bRows.length} movimentos Bolt...`);
        const r = await importIntegrationBatch({
          platform: 'bolt',
          sourceType: 'csv',
          fileName: `Bolt_${bucket.key}_07_13_Dez_2026.csv`,
          companyAccountLabel: bucket.label,
          targetCompanyId: bucket.companyId,
          rows: bRows,
        });
        imported += r.importedCount;
        duplicates += r.duplicateCount;
        unmatched += r.unmatchedCount;
      }

      if (pRows.length > 0) {
        setProgressText(`[${bucket.label}] A importar ${pRows.length} carregamentos PRIO Elétrico...`);
        const r = await importIntegrationBatch({
          platform: 'prio_electric',
          sourceType: 'csv',
          fileName: `PRIO_Eletrico_${bucket.key}_07_13_Dez_2026.csv`,
          companyAccountLabel: bucket.label,
          targetCompanyId: bucket.companyId,
          rows: pRows,
        });
        imported += r.importedCount;
        duplicates += r.duplicateCount;
        unmatched += r.unmatchedCount;
      }
    }

    return { imported, duplicates, unmatched };
  };

  const handleRunRegisterOnly = async () => {
    setRunningAction('register');
    setResultBanner(null);
    setProgressText('');
    try {
      const compRes = await ensureSeparatedCompaniesExist();
      const res = await executeCadastros(compRes);
      setResultBanner({
        type: 'ok',
        text: `Empresas separadas com sucesso!${compRes.createdChristianny ? ' Empresa Christianny Carvalho Lda. criada.' : ''} Cadastros: ${res.sidneiDrivers} motorista(s) em Sidnei Faria, ${res.chrisDrivers} motorista(s) em Christianny Carvalho, ${res.driversUpdated} atualizado(s), ${res.vehiclesCreated} viatura(s) e ${res.cardsCreated} cartão(ões) PRIO Elétrico.`,
        sidneiId: compRes.sidneiId,
        christiannyId: compRes.christiannyId,
      });
    } catch (err) {
      setResultBanner({
        type: 'err',
        text: formatSaveError(err, 'Erro durante o cadastro separado por empresa.'),
      });
    } finally {
      setRunningAction(null);
      setProgressText('');
    }
  };

  const handleRunImportOnly = async () => {
    setRunningAction('import');
    setResultBanner(null);
    setProgressText('');
    try {
      const compRes = await ensureSeparatedCompaniesExist();
      const res = await executeImportsByCompany(compRes);
      setResultBanner({
        type: res.unmatched > 0 ? 'warn' : 'ok',
        text: `Importação separada concluída: ${res.imported} movimento(s) gravado(s) na empresa correta, ${res.duplicates} duplicado(s) ignorado(s) e ${res.unmatched} pendente(s) de associação.`,
        sidneiId: compRes.sidneiId,
        christiannyId: compRes.christiannyId,
      });
      onImportDone?.();
    } catch (err) {
      setResultBanner({
        type: 'err',
        text: formatSaveError(err, 'Erro ao importar os movimentos Uber/Bolt/PRIO.'),
      });
    } finally {
      setRunningAction(null);
      setProgressText('');
    }
  };

  const handleRunAllSeparated = async () => {
    setRunningAction('all');
    setResultBanner(null);
    setProgressText('');
    try {
      const compRes = await ensureSeparatedCompaniesExist();
      const cad = await executeCadastros(compRes);
      setProgressText('A sincronizar cadastros das 2 empresas antes de importar os movimentos...');
      await new Promise((resolve) => setTimeout(resolve, 1100));
      const imp = await executeImportsByCompany(compRes);
      setResultBanner({
        type: imp.unmatched > 0 ? 'warn' : 'ok',
        text: `Separação e cadastro concluídos!${compRes.createdChristianny ? ' Empresa Christianny Carvalho Lda. criada.' : ''} Sidnei Faria: ${cad.sidneiDrivers} novo(s) motorista(s). Christianny Carvalho: ${cad.chrisDrivers} novo(s) motorista(s). Viaturas: ${cad.vehiclesCreated} criada(s). Cartões PRIO: ${cad.cardsCreated} registado(s). Movimentos: ${imp.imported} importado(s) (${imp.duplicates} duplicados ignorados) — zero mistura entre empresas.`,
        sidneiId: compRes.sidneiId,
        christiannyId: compRes.christiannyId,
      });
    } catch (err) {
      setResultBanner({
        type: 'err',
        text: formatSaveError(err, 'Erro ao separar empresas, cadastrar e importar.'),
      });
    } finally {
      setRunningAction(null);
      setProgressText('');
    }
  };

  return (
    <div className="space-y-5">
      {/* Multi-Company Separation Status Card */}
      <div className="p-5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-zinc-950 dark:text-white flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#C6A15B]" />
              <span>Separação de Empresas & Cadastro — Uber, Bolt e PRIO Elétrico</span>
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Cada motorista, viatura, cartão PRIO e movimento é gravado automaticamente no <code className="font-mono">companyId</code> da sua empresa, garantindo isolamento total no ERP.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              multiple
              onChange={handleUploadCustomCsvs}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={loadingFiles || Boolean(runningAction)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-900 cursor-pointer"
            >
              <FileUp className="w-3.5 h-3.5" />
              <span>Carregar Outros CSVs</span>
            </button>
            <button
              type="button"
              onClick={loadBundledRealCsvs}
              disabled={loadingFiles || Boolean(runningAction)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-900 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
              <span>Recarregar 6 CSVs</span>
            </button>
          </div>
        </div>

        {/* Visual Split of the 2 Portuguese Companies */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
          <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#C6A15B]" />
                <span className="text-xs font-bold text-zinc-950 dark:text-white">
                  1. {sidneiCompany?.companyName || 'Sidnei Faria Unipessoal Lda.'}
                </span>
              </div>
              <p className="text-[11px] text-zinc-500">
                21 motoristas · 1 viatura (BR-84-NL) · 7 cartões PRIO · 64 movimentos (Uber + Bolt + PRIO)
              </p>
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30">
                Ativa no ERP
              </span>
              {activeCompany.id !== sidneiCompanyId && (
                <button
                  type="button"
                  onClick={() => setActiveCompanyId(sidneiCompanyId)}
                  className="text-[10px] underline text-[#9A7732] dark:text-[#D4AF37] cursor-pointer"
                >
                  Alternar para Sidnei
                </button>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#C6A15B]" />
                <span className="text-xs font-bold text-zinc-950 dark:text-white">
                  2. {christiannyCompany?.companyName || 'Christianny Carvalho Unipessoal Lda.'}
                </span>
              </div>
              <p className="text-[11px] text-zinc-500">
                3 motoristas · 2 cartões PRIO (CHRIS.ELETRICO.04/05) · 9 movimentos (Uber + Bolt + PRIO)
              </p>
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              {christiannyCompany ? (
                <>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30">
                    Empresa Criada
                  </span>
                  {activeCompany.id !== christiannyCompany.id && (
                    <button
                      type="button"
                      onClick={() => setActiveCompanyId(christiannyCompany.id)}
                      className="text-[10px] underline text-[#9A7732] dark:text-[#D4AF37] cursor-pointer"
                    >
                      Alternar para Christianny
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleCreateChristiannyCompanyOnly}
                  disabled={Boolean(runningAction) || !allowCadastros}
                  className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-[#C6A15B]/15 border border-[#C6A15B] text-[#9A7732] dark:text-[#D4AF37] hover:bg-[#C6A15B]/25 cursor-pointer"
                >
                  Criar Agora (ou auto no botão abaixo)
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Company Scope Filter */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-900">
          <span className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider">
            Ver / executar lote:
          </span>
          {[
            { id: 'all' as const, label: 'Ambas Separadas (Recomendado)' },
            { id: 'sidnei' as const, label: 'Apenas Sidnei Faria Lda.' },
            { id: 'christianny' as const, label: 'Apenas Christianny Carvalho Lda.' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setCompanyScope(opt.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer transition-colors ${
                companyScope === opt.id
                  ? 'bg-[#0A0A0B] dark:bg-[#C6A15B] text-white dark:text-zinc-950 border-transparent'
                  : 'bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Feedback Banner with Quick Switch Buttons */}
      {resultBanner && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs space-y-2 ${
            resultBanner.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300'
              : resultBanner.type === 'warn'
                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300'
                : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-300'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <span>{resultBanner.text}</span>
            <button type="button" onClick={() => setResultBanner(null)} className="underline shrink-0 cursor-pointer">
              Fechar
            </button>
          </div>
          {resultBanner.type !== 'err' && resultBanner.sidneiId && resultBanner.christiannyId && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActiveCompanyId(resultBanner.sidneiId!)}
                className="px-2.5 py-1 text-[11px] font-semibold rounded bg-zinc-950 text-white dark:bg-zinc-800 cursor-pointer"
              >
                Abrir Empresa: Sidnei Faria Lda.
              </button>
              <button
                type="button"
                onClick={() => setActiveCompanyId(resultBanner.christiannyId!)}
                className="px-2.5 py-1 text-[11px] font-semibold rounded bg-[#C6A15B] text-zinc-950 cursor-pointer"
              >
                Abrir Empresa: Christianny Carvalho Lda.
              </button>
              {onImportDone && (
                <button
                  type="button"
                  onClick={onImportDone}
                  className="px-2.5 py-1 text-[11px] font-semibold rounded border border-current cursor-pointer"
                >
                  Ver Movimentos na Reconciliação
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {progressText && (
        <div className="px-4 py-2.5 rounded-xl bg-zinc-900 text-[#D4AF37] text-xs font-mono flex items-center gap-2">
          <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>{progressText}</span>
        </div>
      )}

      {scopedData && (
        <>
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>Motoristas Uber + Bolt</span>
                <Users className="w-4 h-4 text-[#C6A15B]" />
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-zinc-950 dark:text-white">
                {scopedData.drivers.length}
              </p>
              <p className="text-[11px] text-zinc-500">
                {scopedData.uberRecs.length} linhas Uber · {scopedData.boltRecs.length} linhas Bolt
              </p>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>Viaturas Detetadas</span>
                <Car className="w-4 h-4 text-[#C6A15B]" />
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-zinc-950 dark:text-white">
                {scopedData.vehicles.length}
              </p>
              <p className="text-[11px] text-zinc-500">
                {scopedData.vehicles.map((v) => v.plate).join(', ') || 'Sem matrícula preenchida'}
              </p>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>Cartões Frota (Motorista)</span>
                <CreditCard className="w-4 h-4 text-[#C6A15B]" />
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-zinc-950 dark:text-white">
                {scopedData.cards.length}
              </p>
              <p className="text-[11px] text-zinc-500">
                {scopedData.prioRecs.length} carregamentos · vínculo no contrato/motorista
              </p>
            </div>

            <div className="p-4 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>Totais Semana (07–14 Dez)</span>
                <Zap className="w-4 h-4 text-[#C6A15B]" />
              </div>
              <p className="mt-1.5 font-mono text-sm font-bold text-zinc-950 dark:text-white">
                Uber {formatCurrency(scopedData.uberRecs.reduce((s, r) => s + (r.netAmount || 0), 0), language, cur)}
              </p>
              <p className="text-[11px] font-mono text-zinc-500">
                Bolt {formatCurrency(scopedData.boltRecs.reduce((s, r) => s + (r.netAmount || 0), 0), language, cur)} · PRIO{' '}
                {formatCurrency(scopedData.prioRecs.reduce((s, r) => s + (r.netAmount || 0), 0), language, cur)}
              </p>
            </div>
          </div>

          {/* Safety Alerts: Filtered Bank Transfers & Antonio Merge Hint */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {scopedData.transfers.length > 0 && (
              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-900 dark:text-emerald-300 space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Transferências bancárias das empresas filtradas (não criam motoristas falsos):</span>
                </p>
                {scopedData.transfers.map((tr) => (
                  <p key={tr.uuid || tr.companyLabel} className="font-mono text-[11px] pl-5">
                    · {tr.companyLabel}: {formatCurrency(tr.amount, language, cur)}
                  </p>
                ))}
              </div>
            )}

            {scopedData.possibleMergeHints.length > 0 && (companyScope === 'all' || companyScope === 'sidnei') && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-300 space-y-2">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Verificação nominal (Sidnei Faria Lda.):</span>
                </p>
                {scopedData.possibleMergeHints.map((h, i) => (
                  <p key={i} className="text-[11px]">
                    <strong>{h.driverAName}</strong> (Uber) vs <strong>{h.driverBName}</strong> (Bolt) — mantidos em fichas separadas.
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* Primary Action Bar + Global Select All / Deselect All */}
          <div className="p-4 rounded-xl bg-zinc-950 border border-[#C6A15B]/40 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-zinc-300">
                <p className="font-semibold text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#C6A15B]" />
                  <span>Seleção Operacional — Escolha Tudo ou Apenas o que Pretende Cadastrar / Importar</span>
                </p>
                <p className="text-[11px] text-zinc-400">
                  Selecionados:{' '}
                  <strong className="text-white font-mono">{selectedDriversList.length}/{scopedData.drivers.length} motoristas</strong> ·{' '}
                  <strong className="text-white font-mono">{selectedCardsList.length}/{scopedData.cards.length} cartões/viaturas</strong> ·{' '}
                  <strong className="text-white font-mono">{selectedMovementsCount} movimentos</strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={selectAllEverything}
                  className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg bg-zinc-800 text-white hover:bg-zinc-700 cursor-pointer"
                >
                  Selecionar Tudo
                </button>
                <button
                  type="button"
                  onClick={deselectAllEverything}
                  className="px-2.5 py-1.5 text-[11px] font-semibold rounded-lg border border-zinc-700 text-zinc-300 hover:bg-zinc-900 cursor-pointer"
                >
                  Desmarcar Tudo
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-zinc-800/80">
              <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-300">
                <span className="text-[11px] uppercase tracking-wider text-zinc-400 font-semibold">Movimentos a importar:</span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedPlatforms.uber}
                    onChange={(e) => setSelectedPlatforms((p) => ({ ...p, uber: e.target.checked }))}
                    className="accent-[#C6A15B]"
                  />
                  <span>Uber ({scopedData.uberRecs.length})</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedPlatforms.bolt}
                    onChange={(e) => setSelectedPlatforms((p) => ({ ...p, bolt: e.target.checked }))}
                    className="accent-[#C6A15B]"
                  />
                  <span>Bolt ({scopedData.boltRecs.length})</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedPlatforms.prio_electric}
                    onChange={(e) => setSelectedPlatforms((p) => ({ ...p, prio_electric: e.target.checked }))}
                    className="accent-[#C6A15B]"
                  />
                  <span>PRIO Elétrico ({scopedData.prioRecs.length})</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {allowCadastros && (
                  <button
                    type="button"
                    onClick={handleRunRegisterOnly}
                    disabled={Boolean(runningAction) || (selectedDriversList.length === 0 && selectedCardsList.length === 0)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#C6A15B] text-[#D4AF37] hover:bg-[#C6A15B]/10 cursor-pointer disabled:opacity-40"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>
                      1. Cadastrar Selecionados ({selectedDriversList.length} mot. · {selectedCardsList.length} cartões)
                    </span>
                  </button>
                )}
                {allowImport && (
                  <button
                    type="button"
                    onClick={handleRunImportOnly}
                    disabled={Boolean(runningAction) || selectedMovementsCount === 0}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-zinc-700 text-zinc-200 hover:bg-zinc-900 cursor-pointer disabled:opacity-40"
                  >
                    <FileUp className="w-3.5 h-3.5" />
                    <span>2. Importar Movimentos ({selectedMovementsCount})</span>
                  </button>
                )}
                {allowCadastros && allowImport && (
                  <button
                    type="button"
                    onClick={handleRunAllSeparated}
                    disabled={
                      Boolean(runningAction) ||
                      (selectedDriversList.length === 0 && selectedCardsList.length === 0 && selectedMovementsCount === 0)
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-lg bg-[#C6A15B] text-zinc-950 hover:bg-[#D4AF37] cursor-pointer disabled:opacity-40"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Executar Selecionados</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Section 1: PRIO Fleet Cards (Bound to Driver / Contract — NOT by License Plate) */}
          <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-zinc-950 dark:text-white uppercase tracking-wider flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[#C6A15B]" />
                  <span>
                    Cartões Frota PRIO Elétrico — Vínculo no Motorista / Contrato ({selectedCardsList.length} de {scopedData.cards.length} selecionados)
                  </span>
                </h3>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Cartões elétricos e de combustão são anexados ao contrato no motorista (não por matrícula). Selecione o motorista titular ou associe depois na ficha do contrato.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCardCodes(new Set(scopedData.cards.map((c) => c.cardCode)))}
                  className="px-2 py-1 text-[11px] font-semibold rounded bg-zinc-100 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Selecionar Todos
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCardCodes(new Set())}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
                >
                  Desmarcar Todos
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                  <tr>
                    <th className="px-3 py-2 w-9">
                      <input
                        type="checkbox"
                        aria-label="Selecionar ou desmarcar todos os cartões PRIO"
                        checked={scopedData.cards.length > 0 && selectedCardsList.length === scopedData.cards.length}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedCardCodes(new Set(scopedData.cards.map((c) => c.cardCode)));
                          else setSelectedCardCodes(new Set());
                        }}
                        className="accent-[#C6A15B] cursor-pointer"
                      />
                    </th>
                    <th className="text-left px-3 py-2 font-semibold">Empresa Destino</th>
                    <th className="text-left px-3 py-2 font-semibold">Cartão PRIO (CardCode)</th>
                    <th className="text-left px-3 py-2 font-semibold">Etiqueta Frota</th>
                    <th className="text-left px-3 py-2 font-semibold">Motorista / Contrato Titular</th>
                    <th className="text-right px-3 py-2 font-semibold">Sessões / kWh</th>
                    <th className="text-right px-3 py-2 font-semibold">Total c/IVA</th>
                    <th className="text-left px-3 py-2 font-semibold">Estado na Empresa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {scopedData.cards.map((card) => {
                    const isChecked = selectedCardCodes.has(card.cardCode);
                    const targetCid = resolveCompanyIdForKey(card.companyKey);
                    const rec = getAuthorizedCompanyRecords(targetCid);
                    const existingCard = rec.fleetCardAssignments.find(
                      (fc) => fc.cardOrIdentifier.trim().toLowerCase() === card.cardCode.toLowerCase()
                    );
                    const companyCandDrivers = scopedData.drivers.filter(
                      (d) => d.companyKey === card.companyKey
                    );
                    const selectedVal =
                      selectedDriverByCard[card.cardCode] ??
                      (existingCard?.driverId ? `client:${existingCard.driverId}` : '');

                    return (
                      <tr
                        key={card.cardCode}
                        className={`transition-colors ${
                          isChecked
                            ? 'bg-[#C6A15B]/5 hover:bg-[#C6A15B]/10'
                            : 'opacity-55 hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40'
                        }`}
                      >
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleCardSelection(card.cardCode)}
                            className="accent-[#C6A15B] cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-2 font-medium text-zinc-700 dark:text-zinc-300">{card.companyName}</td>
                        <td className="px-3 py-2 font-mono text-[11px] text-zinc-900 dark:text-zinc-200">
                          {card.cardCode}
                        </td>
                        <td className="px-3 py-2 font-semibold text-zinc-950 dark:text-white">
                          {card.mobileCardLabel}
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={selectedVal}
                            onChange={(e) =>
                              setSelectedDriverByCard((prev) => ({
                                ...prev,
                                [card.cardCode]: e.target.value,
                              }))
                            }
                            className="w-52 px-2 py-1 text-[11px] rounded bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100"
                          >
                            <option value="">— Vincular depois no contrato —</option>
                            {rec.clients.length > 0 && (
                              <optgroup label="Motoristas Cadastrados">
                                {rec.clients.map((cli) => {
                                  const actCt = contracts.find(
                                    (ct) =>
                                      !ct.deletedAt &&
                                      (!ct.companyId || ct.companyId === targetCid) &&
                                      ct.clientId === cli.id &&
                                      (ct.status === 'active' || ct.status === 'reserved')
                                  );
                                  return (
                                    <option key={cli.id} value={`client:${cli.id}`}>
                                      {cli.name}
                                      {actCt ? ` · ${actCt.contractNumber}` : ''}
                                    </option>
                                  );
                                })}
                              </optgroup>
                            )}
                            {companyCandDrivers.length > 0 && (
                              <optgroup label="Motoristas deste Lote CSV">
                                {companyCandDrivers.map((cand) => (
                                  <option key={cand.key} value={`cand:${cand.key}`}>
                                    {cand.fullName} (CSV)
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {card.sessionsCount}x · {card.totalKwh.toFixed(1)} kWh
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-zinc-950 dark:text-white">
                          {formatCurrency(card.totalWithVat, language, cur)}
                        </td>
                        <td className="px-3 py-2">
                          {existingCard ? (
                            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              {existingCard.driverName
                                ? `Vinculado: ${existingCard.driverName}`
                                : selectedVal
                                  ? 'Atualizar motorista'
                                  : 'Cartão cadastrado'}
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              {selectedVal ? 'Criar cartão p/ motorista' : 'Criar cartão'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Section 2: Drivers Uber + Bolt */}
          <div className="rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-zinc-950 dark:text-white uppercase tracking-wider flex items-center gap-2">
                <Users className="w-4 h-4 text-[#C6A15B]" />
                <span>
                  Motoristas Uber & Bolt Detetados ({selectedDriversList.length} de {scopedData.drivers.length} selecionados)
                </span>
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedDriverKeys(new Set(scopedData.drivers.map((d) => d.key)))}
                  className="px-2 py-1 text-[11px] font-semibold rounded bg-zinc-100 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Selecionar Todos
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDriverKeys(new Set())}
                  className="px-2 py-1 text-[11px] font-medium rounded border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
                >
                  Desmarcar Todos
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                  <tr>
                    <th className="px-3 py-2 w-9">
                      <input
                        type="checkbox"
                        aria-label="Selecionar ou desmarcar todos os motoristas"
                        checked={scopedData.drivers.length > 0 && selectedDriversList.length === scopedData.drivers.length}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedDriverKeys(new Set(scopedData.drivers.map((d) => d.key)));
                          else setSelectedDriverKeys(new Set());
                        }}
                        className="accent-[#C6A15B] cursor-pointer"
                      />
                    </th>
                    <th className="text-left px-3 py-2 font-semibold">Motorista</th>
                    <th className="text-left px-3 py-2 font-semibold">Empresa Destino</th>
                    <th className="text-left px-3 py-2 font-semibold">Contacto (Bolt)</th>
                    <th className="text-left px-3 py-2 font-semibold">IDs Externos</th>
                    <th className="text-right px-3 py-2 font-semibold">Uber Líq.</th>
                    <th className="text-right px-3 py-2 font-semibold">Bolt Líq.</th>
                    <th className="text-left px-3 py-2 font-semibold">Estado na Empresa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                  {scopedData.drivers.map((drv) => {
                    const isChecked = selectedDriverKeys.has(drv.key);
                    const targetCid = resolveCompanyIdForKey(drv.companyKey);
                    const { matchedClient, matchedParty } = findExistingDriverInCompany(drv, targetCid);
                    const hasAllCodes =
                      Boolean(matchedParty || matchedClient) &&
                      (!drv.uberCode ||
                        matchedParty?.driverProfile?.uberCode === drv.uberCode ||
                        matchedClient?.tvdeProfile?.uberCode === drv.uberCode) &&
                      (!drv.boltCode ||
                        matchedParty?.driverProfile?.boltCode === drv.boltCode ||
                        matchedClient?.tvdeProfile?.boltCode === drv.boltCode);

                    return (
                      <tr
                        key={drv.key}
                        onClick={() => toggleDriverSelection(drv.key)}
                        className={`transition-colors cursor-pointer ${
                          isChecked
                            ? 'bg-[#C6A15B]/5 hover:bg-[#C6A15B]/10'
                            : 'opacity-55 hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40'
                        }`}
                      >
                        <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleDriverSelection(drv.key)}
                            className="accent-[#C6A15B] cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-2 font-semibold text-zinc-950 dark:text-white">{drv.fullName}</td>
                        <td className="px-3 py-2 font-medium text-zinc-700 dark:text-zinc-300">{drv.companyName}</td>
                        <td className="px-3 py-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                          {drv.email && <p>{drv.email}</p>}
                          {drv.phone && <p className="font-mono text-zinc-500">{drv.phone}</p>}
                          {!drv.email && !drv.phone && <span className="text-zinc-400">— (apenas Uber)</span>}
                        </td>
                        <td className="px-3 py-2 font-mono text-[10px] text-zinc-500 space-y-0.5">
                          {drv.uberCode && <p>Uber: {drv.uberCode.slice(0, 13)}…</p>}
                          {drv.boltCode && <p>Bolt: {drv.boltCode.slice(0, 13)}…</p>}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {drv.uberNet > 0 ? formatCurrency(drv.uberNet, language, cur) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {drv.boltNet > 0 ? formatCurrency(drv.boltNet, language, cur) : '—'}
                        </td>
                        <td className="px-3 py-2">
                          {hasAllCodes ? (
                            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              Já cadastrado
                            </span>
                          ) : matchedParty || matchedClient ? (
                            <span className="text-[11px] font-semibold text-[#9A7732] dark:text-[#D4AF37]">
                              Atualizar códigos
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                              Novo motorista
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
