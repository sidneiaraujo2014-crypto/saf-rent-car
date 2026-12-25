export interface PostalLookupResult {
  postalCode: string;
  city: string;
  district?: string;
  street?: string;
  country: 'PT';
  source: 'geoapi_pt' | 'prefix_fallback';
}

const PT_PREFIX_FALLBACK: Array<{ min: number; max: number; city: string; district: string }> = [
  { min: 1000, max: 1999, city: 'Lisboa', district: 'Lisboa' },
  { min: 2000, max: 2099, city: 'Santarém', district: 'Santarém' },
  { min: 2400, max: 2499, city: 'Leiria', district: 'Leiria' },
  { min: 2600, max: 2799, city: 'Sintra / Cascais / Loures', district: 'Lisboa' },
  { min: 2800, max: 2999, city: 'Almada / Setúbal', district: 'Setúbal' },
  { min: 3000, max: 3099, city: 'Coimbra', district: 'Coimbra' },
  { min: 3500, max: 3599, city: 'Viseu', district: 'Viseu' },
  { min: 3800, max: 3899, city: 'Aveiro', district: 'Aveiro' },
  { min: 4000, max: 4399, city: 'Porto', district: 'Porto' },
  { min: 4400, max: 4499, city: 'Vila Nova de Gaia / Matosinhos', district: 'Porto' },
  { min: 4700, max: 4719, city: 'Braga', district: 'Braga' },
  { min: 4720, max: 4799, city: 'Famalicão / Barcelos / Vila Verde', district: 'Braga' },
  { min: 4800, max: 4899, city: 'Guimarães', district: 'Braga' },
  { min: 4900, max: 4999, city: 'Viana do Castelo', district: 'Viana do Castelo' },
  { min: 5000, max: 5099, city: 'Vila Real', district: 'Vila Real' },
  { min: 5300, max: 5399, city: 'Bragança', district: 'Bragança' },
  { min: 6000, max: 6099, city: 'Castelo Branco', district: 'Castelo Branco' },
  { min: 6300, max: 6399, city: 'Guarda', district: 'Guarda' },
  { min: 7000, max: 7099, city: 'Évora', district: 'Évora' },
  { min: 7300, max: 7399, city: 'Portalegre', district: 'Portalegre' },
  { min: 7800, max: 7899, city: 'Beja', district: 'Beja' },
  { min: 8000, max: 8099, city: 'Faro', district: 'Faro' },
  { min: 8100, max: 8999, city: 'Algarve', district: 'Faro' },
  { min: 9000, max: 9499, city: 'Funchal', district: 'Madeira' },
  { min: 9500, max: 9999, city: 'Ponta Delgada', district: 'Açores' },
];

export async function lookupPortuguesePostalCode(rawPostal: string): Promise<PostalLookupResult | null> {
  const digits = (rawPostal || '').replace(/\D/g, '');
  if (digits.length !== 7) return null;
  const formatted = `${digits.slice(0, 4)}-${digits.slice(4)}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(`https://json.geoapi.pt/cp/${formatted}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    clearTimeout(timer);
    if (resp.ok) {
      const data = (await resp.json()) as {
        Localidade?: string;
        Concelho?: string;
        Distrito?: string;
        partes?: Array<{ Artéria?: string; Local?: string }>;
      };
      const city = data.Localidade || data.Concelho || '';
      const street = data.partes?.[0]?.Artéria || '';
      if (city || street) {
        return {
          postalCode: formatted,
          city,
          district: data.Distrito,
          street,
          country: 'PT',
          source: 'geoapi_pt',
        };
      }
    }
  } catch {
    // Graceful fallback to offline prefix table
  }

  const prefix = Number(digits.slice(0, 4));
  const match = PT_PREFIX_FALLBACK.find((p) => prefix >= p.min && prefix <= p.max);
  if (match) {
    return {
      postalCode: formatted,
      city: match.city,
      district: match.district,
      country: 'PT',
      source: 'prefix_fallback',
    };
  }
  return null;
}
