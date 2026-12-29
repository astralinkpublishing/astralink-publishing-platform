export interface IfscLookupResult {
  ifsc: string;
  bankName: string;
  branchName: string;
  city: string;
  state: string;
  verifiedOnline: boolean;
}

export const VALID_IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;

const RBI_BANK_PREFIX_MAP: Record<string, string> = {
  SBIN: 'State Bank of India',
  HDFC: 'HDFC Bank',
  ICIC: 'ICICI Bank',
  UTIB: 'Axis Bank',
  PUNB: 'Punjab National Bank',
  BARB: 'Bank of Baroda',
  CNRB: 'Canara Bank',
  UBIN: 'Union Bank of India',
  KKBK: 'Kotak Mahindra Bank',
  BKID: 'Bank of India',
  IDIB: 'Indian Bank',
  INDB: 'IndusInd Bank',
  YESB: 'Yes Bank',
  IDFB: 'IDFC First Bank',
  FDRL: 'Federal Bank',
  IOBA: 'Indian Overseas Bank',
  UCBA: 'UCO Bank',
  MAHB: 'Bank of Maharashtra',
  PSIB: 'Punjab & Sind Bank',
  CBIN: 'Central Bank of India',
  AUBL: 'AU Small Finance Bank',
  BAND: 'Bandhan Bank',
  RATN: 'RBL Bank',
  KARB: 'Karnataka Bank',
  KVBL: 'Karur Vysya Bank',
  SIBL: 'South Indian Bank',
  JAKA: 'Jammu & Kashmir Bank',
  AIRP: 'Airtel Payments Bank',
  PYTM: 'Paytm Payments Bank',
  JIOP: 'Jio Payments Bank',
  IPOS: 'India Post Payments Bank',
  ESFB: 'Equitas Small Finance Bank',
  UJVN: 'Ujjivan Small Finance Bank',
};

const cache = new Map<string, IfscLookupResult>();

export function inferBankNameFromPrefix(rawIfsc: string): string | null {
  const prefix = rawIfsc.trim().toUpperCase().slice(0, 4);
  return RBI_BANK_PREFIX_MAP[prefix] ?? null;
}

export async function lookupIfscDetails(
  rawIfsc: string,
  apiBaseUrl?: string | null,
): Promise<IfscLookupResult | null> {
  const code = rawIfsc.trim().toUpperCase();
  if (!VALID_IFSC_RE.test(code)) return null;
  if (cache.has(code)) return cache.get(code)!;

  const endpoints: string[] = [];
  const cleanBase = apiBaseUrl?.trim().replace(/\/+$/, '');
  if (cleanBase) {
    endpoints.push(`${cleanBase}/api/v1/ifsc/${encodeURIComponent(code)}`);
  } else if (typeof window !== 'undefined' && window.location?.origin) {
    endpoints.push(`${window.location.origin}/api/v1/ifsc/${encodeURIComponent(code)}`);
  }
  endpoints.push(`https://ifsc.razorpay.com/${encodeURIComponent(code)}`);

  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;
      const data = (await res.json()) as Record<string, unknown>;
      const bankName = String(data.bankName ?? data.BANK ?? '').trim();
      const rawBranch = String(data.branchName ?? data.BRANCH ?? '').trim();
      const city = String(data.city ?? data.CITY ?? '').trim();
      const state = String(data.state ?? data.STATE ?? '').trim();
      if (bankName) {
        const branchName =
          city && rawBranch && !rawBranch.toLowerCase().includes(city.toLowerCase())
            ? `${rawBranch}, ${city}`
            : rawBranch || city;
        const result: IfscLookupResult = {
          ifsc: code,
          bankName,
          branchName,
          city,
          state,
          verifiedOnline: true,
        };
        cache.set(code, result);
        return result;
      }
    } catch {
      // Try next endpoint or offline prefix fallback
    }
  }

  const fallbackBank = inferBankNameFromPrefix(code);
  if (fallbackBank) {
    return {
      ifsc: code,
      bankName: fallbackBank,
      branchName: '',
      city: '',
      state: '',
      verifiedOnline: false,
    };
  }
  return null;
}
