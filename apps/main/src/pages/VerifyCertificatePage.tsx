import { useEffect, useState } from 'react';
import { Award, CheckCircle2, ExternalLink, Search, ShieldAlert } from 'lucide-react';

interface VerifiedCertificatePayload {
  verified: boolean;
  certificateId: string;
  bookTitle: string;
  authorName: string;
  isbn?: string;
  edition?: string;
  format?: string;
  publicationYear?: string;
  issuedAt?: string;
  publisherName: string;
  publisherWebsite?: string;
  storeLinks?: Array<{ platform: string; label: string; url: string }>;
}

function extractCertIdFromLocation(): string {
  if (typeof window === 'undefined') return '';
  const match = window.location.pathname.match(/\/verify\/([A-Za-z0-9-]+)/i);
  if (match?.[1]) return decodeURIComponent(match[1]).toUpperCase();
  const params = new URLSearchParams(window.location.search);
  return (params.get('id') || params.get('cert') || '').trim().toUpperCase();
}

export default function VerifyCertificatePage({
  certificateIdProp,
}: {
  certificateIdProp?: string;
}) {
  const [certInput, setCertInput] = useState(
    () => certificateIdProp?.toUpperCase() || extractCertIdFromLocation(),
  );
  const [activeId, setActiveId] = useState(
    () => certificateIdProp?.toUpperCase() || extractCertIdFromLocation(),
  );
  const [loading, setLoading] = useState(Boolean(activeId));
  const [data, setData] = useState<VerifiedCertificatePayload | null>(null);
  const [notFound, setNotFound] = useState('');

  useEffect(() => {
    if (!activeId) {
      setLoading(false);
      setData(null);
      setNotFound('');
      return;
    }
    let alive = true;
    setLoading(true);
    setNotFound('');
    fetch(`/api/v1/public/certificates/${encodeURIComponent(activeId)}`, {
      headers: { Accept: 'application/json' },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('No verified publication record matched this Certificate ID.');
        return (await res.json()) as VerifiedCertificatePayload;
      })
      .then((payload) => {
        if (alive) {
          setData(payload);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (alive) {
          setData(null);
          setNotFound(
            err instanceof Error ? err.message : 'Unable to verify this certificate ID.',
          );
          setLoading(false);
        }
      });
    return () => {
      alive = false;
    };
  }, [activeId]);

  return (
    <main className="min-h-screen bg-gradient-to-b from-[#071D49] via-[#0A2A66] to-[#F6F8FC] px-4 py-12 sm:px-6">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="text-center text-white space-y-2">
          <a href="/" className="inline-block">
            <img
              src="/assets/identity/astralink-horizontal.svg"
              alt="Astralink Publishing"
              className="mx-auto h-10 w-auto brightness-0 invert"
            />
          </a>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Publication Certificate Verification
          </h1>
          <p className="text-sm text-white/75">
            Official Registry · Astralink Publishing
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const cleaned = certInput.trim().toUpperCase();
            if (!cleaned) return;
            setActiveId(cleaned);
            if (typeof window !== 'undefined') {
              window.history.replaceState(null, '', `/verify/${encodeURIComponent(cleaned)}`);
            }
          }}
          className="flex gap-2 rounded-2xl border border-white/15 bg-white/95 p-2 shadow-lg backdrop-blur-md"
        >
          <input
            type="text"
            aria-label="Certificate ID"
            placeholder="Enter Certificate ID (e.g. AST-CERT-2026-0001)"
            value={certInput}
            onChange={(e) => setCertInput(e.target.value.toUpperCase())}
            className="min-h-11 flex-1 rounded-xl px-4 font-mono text-sm font-semibold text-[#0F172A] focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A2A66] px-5 text-sm font-semibold text-white transition hover:bg-[#143B85] cursor-pointer"
          >
            <Search className="size-4" />
            <span>Verify</span>
          </button>
        </form>

        {loading ? (
          <div className="rounded-3xl border border-[#DCE4EF] bg-white p-10 text-center text-sm font-medium text-[#475569] shadow-xl">
            Checking official publication registry…
          </div>
        ) : data?.verified ? (
          <section className="overflow-hidden rounded-3xl border-2 border-[#CE6C2F]/40 bg-[#FEFCF8] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E8DFD1] bg-gradient-to-r from-[#0A2A66] to-[#153B84] px-6 py-4 text-white">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="size-5 text-[#4ADE80]" />
                <span className="text-sm font-bold tracking-wide uppercase">
                  Verified Official Publication
                </span>
              </div>
              <span className="rounded-full bg-white/15 px-3 py-1 font-mono text-xs font-semibold">
                {data.certificateId}
              </span>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              <div className="flex items-start gap-4">
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#EEF3FB] text-[#0A2A66]">
                  <Award className="size-6" />
                </span>
                <div className="space-y-1">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#CE6C2F]">
                    Published Literary Work
                  </div>
                  <h2 className="font-serif text-2xl font-bold text-[#0F172A]">
                    {data.bookTitle}
                  </h2>
                  <p className="text-base font-medium text-[#334155]">
                    Authored by <strong className="text-[#0A2A66]">{data.authorName}</strong>
                  </p>
                </div>
              </div>

              <dl className="grid grid-cols-1 gap-3 rounded-2xl border border-[#E6DEC8] bg-white p-5 text-sm sm:grid-cols-2">
                {data.isbn && (
                  <div>
                    <dt className="text-xs font-medium text-[#64748B]">ISBN</dt>
                    <dd className="mt-0.5 font-mono font-bold text-[#0F172A]">{data.isbn}</dd>
                  </div>
                )}
                {data.edition && (
                  <div>
                    <dt className="text-xs font-medium text-[#64748B]">Edition</dt>
                    <dd className="mt-0.5 font-semibold text-[#0F172A]">{data.edition}</dd>
                  </div>
                )}
                {data.format && (
                  <div>
                    <dt className="text-xs font-medium text-[#64748B]">Format</dt>
                    <dd className="mt-0.5 font-semibold text-[#0F172A]">{data.format}</dd>
                  </div>
                )}
                {data.publicationYear && (
                  <div>
                    <dt className="text-xs font-medium text-[#64748B]">Year of Publication</dt>
                    <dd className="mt-0.5 font-semibold text-[#0F172A]">
                      {data.publicationYear}
                    </dd>
                  </div>
                )}
                <div>
                  <dt className="text-xs font-medium text-[#64748B]">Imprint / Publisher</dt>
                  <dd className="mt-0.5 font-semibold text-[#0A2A66]">{data.publisherName}</dd>
                </div>
                {data.issuedAt && (
                  <div>
                    <dt className="text-xs font-medium text-[#64748B]">Certificate Issued</dt>
                    <dd className="mt-0.5 font-semibold text-[#0F172A]">
                      {new Date(data.issuedAt).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </dd>
                  </div>
                )}
              </dl>

              {data.storeLinks && data.storeLinks.length > 0 && (
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                    Available On Official Stores
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {data.storeLinks.map((link) => (
                      <a
                        key={link.platform + link.url}
                        href={link.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-4 py-2 text-xs font-semibold text-[#0A2A66] transition hover:border-[#0A2A66] hover:bg-[#EEF3FB]"
                      >
                        <span>{link.label}</span>
                        <ExternalLink className="size-3.5" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        ) : notFound ? (
          <section className="rounded-3xl border border-[#FECACA] bg-white p-8 text-center shadow-xl space-y-2">
            <ShieldAlert className="mx-auto size-8 text-[#DC2626]" />
            <h2 className="text-base font-bold text-[#0F172A]">Record Not Found</h2>
            <p className="text-sm text-[#64748B]">{notFound}</p>
          </section>
        ) : null}
      </div>
    </main>
  );
}
