import type { CompanyConfig, Vehicle, VehicleCatalogOptions } from '../types/erp';

export const DEFAULT_VEHICLE_BRANDS: string[] = [
  'Alfa Romeo',
  'Audi',
  'BMW',
  'BYD',
  'Chevrolet',
  'Citroën',
  'Cupra',
  'Dacia',
  'DS Automobiles',
  'Fiat',
  'Ford',
  'Honda',
  'Hyundai',
  'Iveco',
  'Jeep',
  'Kia',
  'Land Rover',
  'Leapmotor',
  'Lexus',
  'Mazda',
  'Mercedes-Benz',
  'MG',
  'Mini',
  'Mitsubishi',
  'Nissan',
  'Opel',
  'Peugeot',
  'Polestar',
  'Porsche',
  'Renault',
  'Seat',
  'Škoda',
  'Smart',
  'Suzuki',
  'Tesla',
  'Toyota',
  'Volkswagen',
  'Volvo',
];

export const DEFAULT_MODELS_BY_BRAND: Record<string, string[]> = {
  Audi: ['A1', 'A3', 'A4', 'A5', 'A6', 'Q2', 'Q3', 'Q4 e-tron', 'Q5'],
  BMW: ['Série 1', 'Série 2', 'Série 3', 'Série 4', 'Série 5', 'X1', 'X2', 'X3', 'i4', 'iX1'],
  BYD: ['Dolphin', 'Atto 3', 'Seal', 'Seal U', 'Tang', 'Han'],
  'Citroën': ['C1', 'C3', 'ë-C3', 'C3 Aircross', 'C4', 'ë-C4', 'C4 X', 'C5 Aircross', 'Berlingo', 'Jumpy'],
  Cupra: ['Born', 'Formentor', 'Leon', 'Tavascan'],
  Dacia: ['Sandero', 'Sandero Stepway', 'Logan', 'Jogger', 'Duster', 'Spring'],
  Fiat: ['500', '500e', '500X', '600', 'Panda', 'Tipo', 'Doblo', 'Ducato'],
  Ford: ['Fiesta', 'Focus', 'Puma', 'Kuga', 'Explorer', 'Mustang Mach-E', 'Transit', 'Transit Custom'],
  Honda: ['Jazz', 'Civic', 'HR-V', 'ZR-V', 'CR-V'],
  Hyundai: ['i10', 'i20', 'i30', 'Bayon', 'Kauai', 'Kona', 'Tucson', 'Ioniq 5', 'Ioniq 6'],
  Jeep: ['Avenger', 'Renegade', 'Compass'],
  Kia: ['Picanto', 'Rio', 'Stonic', 'Ceed', 'XCeed', 'Niro', 'Sportage', 'EV3', 'EV6'],
  Mazda: ['Mazda2', 'Mazda3', 'CX-30', 'CX-5', 'MX-30'],
  'Mercedes-Benz': ['Classe A', 'Classe B', 'Classe C', 'Classe E', 'CLA', 'GLA', 'GLB', 'EQA', 'EQB', 'EQE', 'Vito', 'Classe V', 'Sprinter'],
  MG: ['MG3', 'MG4', 'MG5', 'ZS', 'ZS EV', 'HS'],
  Mini: ['Cooper', 'Countryman', 'Clubman'],
  Mitsubishi: ['Space Star', 'Colt', 'ASX', 'Eclipse Cross'],
  Nissan: ['Micra', 'Juke', 'Qashqai', 'X-Trail', 'Leaf', 'Ariya', 'Townstar'],
  Opel: ['Corsa', 'Corsa-e', 'Astra', 'Crossland', 'Mokka', 'Mokka-e', 'Grandland', 'Combo', 'Vivaro'],
  Peugeot: ['208', 'e-208', '2008', 'e-2008', '308', '308 SW', '3008', '508', '5008', 'Partner', 'Rifter', 'Expert'],
  Renault: ['Twingo', 'Clio', 'Captur', 'Megane', 'Megane E-Tech', 'Arkana', 'Austral', 'Symbioz', 'Zoe', 'Kangoo', 'Trafic', 'Master'],
  Seat: ['Ibiza', 'Arona', 'Leon', 'Leon ST', 'Ateca', 'Tarraco'],
  'Škoda': ['Fabia', 'Scala', 'Octavia', 'Kamiq', 'Karoq', 'Superb', 'Enyaq'],
  Smart: ['Fortwo', 'Forfour', '#1', '#3'],
  Suzuki: ['Swift', 'Ignis', 'Vitara', 'S-Cross', 'Swace'],
  Tesla: ['Model 3', 'Model Y', 'Model S', 'Model X'],
  Toyota: ['Aygo X', 'Yaris', 'Yaris Cross', 'Corolla', 'Corolla Touring Sports', 'Auris', 'C-HR', 'Prius', 'RAV4', 'bZ4X', 'Proace', 'Proace City'],
  Volkswagen: ['Polo', 'Golf', 'T-Cross', 'Taigo', 'T-Roc', 'Tiguan', 'Passat', 'ID.3', 'ID.4', 'ID.5', 'Caddy', 'Transporter'],
  Volvo: ['EX30', 'EX40', 'XC40', 'XC60', 'V60', 'S60'],
};

export const DEFAULT_VEHICLE_COLORS: string[] = [
  'Branco',
  'Branco Pérola',
  'Preto',
  'Preto Metalizado',
  'Cinzento',
  'Cinzento Escuro',
  'Cinzento Metalizado',
  'Cinzento Prata',
  'Prata',
  'Azul',
  'Azul Escuro',
  'Azul Metalizado',
  'Vermelho',
  'Vermelho Metalizado',
  'Verde',
  'Verde Escuro',
  'Bege',
  'Castanho',
  'Bordô',
  'Dourado',
  'Laranja',
  'Amarelo',
];

export const VEHICLE_COLOR_SWATCHES: Record<string, string> = {
  branco: '#F8FAFC',
  'branco pérola': '#F1F5F9',
  'branco perola': '#F1F5F9',
  preto: '#111827',
  'preto metalizado': '#1F2937',
  cinzento: '#6B7280',
  'cinzento escuro': '#374151',
  'cinzento metalizado': '#71717A',
  'cinzento prata': '#9CA3AF',
  prata: '#CBD5E1',
  azul: '#2563EB',
  'azul escuro': '#1E3A8A',
  'azul metalizado': '#1D4ED8',
  vermelho: '#DC2626',
  'vermelho metalizado': '#B91C1C',
  verde: '#16A34A',
  'verde escuro': '#14532D',
  bege: '#D6C7B2',
  castanho: '#78350F',
  bordô: '#7F1D1D',
  bordo: '#7F1D1D',
  dourado: '#C6A15B',
  laranja: '#EA580C',
  amarelo: '#EAB308',
};

export const DEFAULT_VEHICLE_VERSIONS: string[] = [
  'Base',
  'Access',
  'Active',
  'Advance',
  'Allure',
  'AMG Line',
  'Avantgarde',
  'Business',
  'Comfort',
  'ComfortPlus',
  'Dynamic',
  'Edition',
  'Elegance',
  'Essential',
  'Evolution',
  'Exclusive',
  'Executive',
  'Expression',
  'FR',
  'GT Line',
  'Highline',
  'Hybrid',
  'Iconic',
  'Intens',
  'Limited',
  'Long Range',
  'M Sport',
  'N Line',
  'Pack Tech',
  'Performance',
  'Plug-in Hybrid',
  'R-Line',
  'S Line',
  'Standard Range',
  'Style',
  'Techno',
  'Titanium',
  'Zen',
];

export function normalizeCatalogKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export function dedupeSortedOptions(lists: Array<string[] | undefined>): string[] {
  const seen = new Map<string, string>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const cleaned = String(raw || '').trim();
      if (!cleaned) continue;
      const key = normalizeCatalogKey(cleaned);
      if (!seen.has(key)) {
        seen.set(key, cleaned);
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, 'pt', { sensitivity: 'base' }));
}

export function getColorSwatchHex(colorName?: string): string | null {
  if (!colorName) return null;
  const norm = normalizeCatalogKey(colorName);
  if (VEHICLE_COLOR_SWATCHES[norm]) return VEHICLE_COLOR_SWATCHES[norm];
  for (const [key, hex] of Object.entries(VEHICLE_COLOR_SWATCHES)) {
    if (norm.includes(key)) return hex;
  }
  return null;
}

export interface MergedVehicleCatalog {
  brands: string[];
  modelsByBrand: Record<string, string[]>;
  allModels: string[];
  colors: string[];
  versions: string[];
  customBrands: string[];
  customColors: string[];
  customVersions: string[];
  customModelsByBrand: Record<string, string[]>;
}

function findMatchingBrandKey(map: Record<string, string[]>, brand: string): string {
  const norm = normalizeCatalogKey(brand);
  if (!norm) return '';
  for (const k of Object.keys(map)) {
    if (normalizeCatalogKey(k) === norm) return k;
  }
  return brand.trim();
}

export function mergeVehicleCatalog(
  companies: CompanyConfig[],
  vehicles: Vehicle[]
): MergedVehicleCatalog {
  const customBrandLists: string[][] = [];
  const customColorLists: string[][] = [];
  const customVersionLists: string[][] = [];
  const customModelsByBrand: Record<string, string[]> = {};

  for (const c of companies) {
    const cat = c.vehicleCatalog;
    if (!cat) continue;
    if (Array.isArray(cat.brands)) customBrandLists.push(cat.brands);
    if (Array.isArray(cat.colors)) customColorLists.push(cat.colors);
    if (Array.isArray(cat.versions)) customVersionLists.push(cat.versions);
    if (cat.modelsByBrand && typeof cat.modelsByBrand === 'object') {
      for (const [b, models] of Object.entries(cat.modelsByBrand)) {
        if (!Array.isArray(models) || !b.trim()) continue;
        const key = findMatchingBrandKey(customModelsByBrand, b);
        customModelsByBrand[key] = dedupeSortedOptions([customModelsByBrand[key], models]);
      }
    }
  }

  const fleetBrands: string[] = [];
  const fleetColors: string[] = [];
  const fleetVersions: string[] = [];
  const fleetModelsByBrand: Record<string, string[]> = {};

  for (const v of vehicles) {
    if (v.deletedAt) continue;
    if (v.brand?.trim() && !/^por completar/i.test(v.brand.trim())) {
      fleetBrands.push(v.brand.trim());
    }
    if (v.color?.trim()) fleetColors.push(v.color.trim());
    if (v.version?.trim()) fleetVersions.push(v.version.trim());
    if (v.brand?.trim() && v.model?.trim() && !/^viatura cartrack/i.test(v.model.trim())) {
      const bKey = findMatchingBrandKey(fleetModelsByBrand, v.brand);
      fleetModelsByBrand[bKey] = dedupeSortedOptions([fleetModelsByBrand[bKey], [v.model.trim()]]);
    }
  }

  const brands = dedupeSortedOptions([DEFAULT_VEHICLE_BRANDS, ...customBrandLists, fleetBrands]);
  const colors = dedupeSortedOptions([DEFAULT_VEHICLE_COLORS, ...customColorLists, fleetColors]);
  const versions = dedupeSortedOptions([DEFAULT_VEHICLE_VERSIONS, ...customVersionLists, fleetVersions]);

  const modelsByBrand: Record<string, string[]> = {};
  const allModelSources: Array<string[] | undefined> = [];
  for (const [b, list] of Object.entries(DEFAULT_MODELS_BY_BRAND)) {
    const key = findMatchingBrandKey(modelsByBrand, b);
    modelsByBrand[key] = dedupeSortedOptions([modelsByBrand[key], list]);
    allModelSources.push(list);
  }
  for (const [b, list] of Object.entries(customModelsByBrand)) {
    const key = findMatchingBrandKey(modelsByBrand, b);
    modelsByBrand[key] = dedupeSortedOptions([modelsByBrand[key], list]);
    allModelSources.push(list);
  }
  for (const [b, list] of Object.entries(fleetModelsByBrand)) {
    const key = findMatchingBrandKey(modelsByBrand, b);
    modelsByBrand[key] = dedupeSortedOptions([modelsByBrand[key], list]);
    allModelSources.push(list);
  }

  return {
    brands,
    modelsByBrand,
    allModels: dedupeSortedOptions(allModelSources),
    colors,
    versions,
    customBrands: dedupeSortedOptions(customBrandLists),
    customColors: dedupeSortedOptions(customColorLists),
    customVersions: dedupeSortedOptions(customVersionLists),
    customModelsByBrand,
  };
}

export function getModelsForBrand(catalog: MergedVehicleCatalog, brand?: string): string[] {
  if (!brand?.trim()) return [];
  const norm = normalizeCatalogKey(brand);
  for (const [k, list] of Object.entries(catalog.modelsByBrand)) {
    if (normalizeCatalogKey(k) === norm) return list;
  }
  return [];
}

export function upsertCatalogOption(
  current: VehicleCatalogOptions | undefined,
  kind: 'brand' | 'model' | 'color' | 'version',
  rawValue: string,
  brandContext?: string
): { next: VehicleCatalogOptions; value: string } {
  const maxLen = kind === 'version' ? 120 : kind === 'model' ? 100 : kind === 'brand' ? 80 : 60;
  const value = rawValue.trim().slice(0, maxLen);
  const next: VehicleCatalogOptions = {
    brands: [...(current?.brands || [])],
    modelsByBrand: { ...(current?.modelsByBrand || {}) },
    colors: [...(current?.colors || [])],
    versions: [...(current?.versions || [])],
  };

  if (kind === 'brand') {
    next.brands = dedupeSortedOptions([next.brands, [value]]).slice(0, 150);
  } else if (kind === 'color') {
    next.colors = dedupeSortedOptions([next.colors, [value]]).slice(0, 100);
  } else if (kind === 'version') {
    next.versions = dedupeSortedOptions([next.versions, [value]]).slice(0, 200);
  } else if (kind === 'model') {
    const brandKey = (brandContext?.trim() || 'Outros').slice(0, 80);
    const existingKey = findMatchingBrandKey(next.modelsByBrand || {}, brandKey);
    const map = next.modelsByBrand || {};
    map[existingKey] = dedupeSortedOptions([map[existingKey], [value]]).slice(0, 100);
    next.modelsByBrand = map;
  }

  return { next, value };
}

export function deleteCatalogOption(
  current: VehicleCatalogOptions | undefined,
  kind: 'brand' | 'model' | 'color' | 'version',
  rawValue: string,
  brandContext?: string
): VehicleCatalogOptions {
  const targetNorm = normalizeCatalogKey(rawValue);
  const next: VehicleCatalogOptions = {
    brands: [...(current?.brands || [])],
    modelsByBrand: { ...(current?.modelsByBrand || {}) },
    colors: [...(current?.colors || [])],
    versions: [...(current?.versions || [])],
  };

  if (kind === 'brand') {
    next.brands = (next.brands || []).filter((x) => normalizeCatalogKey(x) !== targetNorm);
  } else if (kind === 'color') {
    next.colors = (next.colors || []).filter((x) => normalizeCatalogKey(x) !== targetNorm);
  } else if (kind === 'version') {
    next.versions = (next.versions || []).filter((x) => normalizeCatalogKey(x) !== targetNorm);
  } else if (kind === 'model') {
    const map = { ...(next.modelsByBrand || {}) };
    if (brandContext?.trim()) {
      const existingKey = findMatchingBrandKey(map, brandContext);
      if (map[existingKey]) {
        map[existingKey] = map[existingKey].filter((x) => normalizeCatalogKey(x) !== targetNorm);
        if (map[existingKey].length === 0) delete map[existingKey];
      }
    } else {
      for (const k of Object.keys(map)) {
        map[k] = map[k].filter((x) => normalizeCatalogKey(x) !== targetNorm);
        if (map[k].length === 0) delete map[k];
      }
    }
    next.modelsByBrand = map;
  }

  return next;
}
