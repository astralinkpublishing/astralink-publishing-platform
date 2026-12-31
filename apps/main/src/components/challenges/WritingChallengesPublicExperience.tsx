import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowRight,
  Award,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import {
  computeChallengeFeeBreakdown,
  readPreviewChallenges,
} from '../../../../admin/src/features/challenges/challengeModel';
import type { WritingChallengeRecord } from '../../../../admin/src/features/challenges/challengeModel';

function inr(paise: number): string {
  return `₹${Math.round((paise || 0) / 100).toLocaleString('en-IN')}`;
}

export function WritingChallengeHomepageSpotlight({
  onOpenChallenges,
}: {
  onOpenChallenges?: (slug?: string) => void;
} = {}) {
  const [featured, setFeatured] = useState<WritingChallengeRecord | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/v1/public/writing-challenges', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive) return;
        if (data?.homepageFeatured) {
          setFeatured(data.homepageFeatured);
        }
      })
      .catch(() => {
        const localHit = readPreviewChallenges().find(
          (c) => c.showFlyerOnHomepage && c.status === 'open',
        );
        if (alive && localHit) setFeatured(localHit);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!featured) return null;

  const fee = computeChallengeFeeBreakdown(featured.entryFeePaise, featured.gstMode);
  const targetHref = `/writing-challenges/${encodeURIComponent(featured.slug)}`;

  return (
    <section
      aria-label="Active Writing Challenge"
      className="mx-auto max-w-6xl px-4 py-10 sm:px-6"
    >
      <div className="overflow-hidden rounded-3xl border border-[#0A2A66]/20 bg-gradient-to-br from-[#071D49] via-[#0A2A66] to-[#133880] text-white shadow-2xl">
        <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-12">
          {featured.flyerImageUrl && (
            <div className="lg:col-span-5">
              <img
                src={featured.flyerImageUrl}
                alt={featured.title}
                className="h-full max-h-[440px] w-full object-cover"
              />
            </div>
          )}

          <div
            className={`space-y-5 p-6 sm:p-8 ${
              featured.flyerImageUrl ? 'lg:col-span-7' : 'lg:col-span-12'
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wider">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#CE6C2F] px-3 py-1 text-white">
                <Sparkles className="size-3.5" />
                <span>Multi-Author Writing Challenge</span>
              </span>
              <span className="rounded-full bg-white/15 px-3 py-1">{featured.language}</span>
              <span className="rounded-full bg-white/15 px-3 py-1">{featured.genre}</span>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                {featured.title}
              </h2>
              {featured.subtitle && (
                <p className="text-sm text-white/80">{featured.subtitle}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-2xl bg-white/10 p-4 text-xs sm:grid-cols-3">
              <div>
                <div className="text-white/65">Submission Deadline</div>
                <div className="mt-0.5 font-bold">{featured.submissionDeadline}</div>
              </div>
              <div>
                <div className="text-white/65">Expected Book Release</div>
                <div className="mt-0.5 font-bold text-[#FDE68A]">
                  {featured.expectedPublicationDate}
                </div>
              </div>
              <div>
                <div className="text-white/65">Entry Fee</div>
                <div className="mt-0.5 font-extrabold">
                  {featured.entryFeePaise === 0
                    ? 'Free Entry'
                    : `${inr(fee.payableTotalPaise)} (${fee.priceSuffixLabel})`}
                </div>
              </div>
            </div>

            <ul className="grid grid-cols-1 gap-2 text-xs text-white/90 sm:grid-cols-2">
              {featured.deliverables.slice(0, 4).map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-[#4ADE80]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href={targetHref}
                onClick={
                  onOpenChallenges
                    ? (e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                          e.preventDefault();
                          onOpenChallenges(featured.slug);
                        }
                      }
                    : undefined
                }
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-extrabold text-[#0A2A66] shadow-md transition hover:bg-[#EEF3FB]"
              >
                <span>Participate in Challenge</span>
                <ArrowRight className="size-4" />
              </a>
              <a
                href="/writing-challenges"
                onClick={
                  onOpenChallenges
                    ? (e) => {
                        if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                          e.preventDefault();
                          onOpenChallenges(undefined);
                        }
                      }
                    : undefined
                }
                className="inline-flex min-h-11 items-center px-3 text-xs font-semibold text-white/85 hover:text-white hover:underline"
              >
                View All Writing Challenges →
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export interface WritingChallengesPublicPageProps {
  slugFromRoute?: string;
  getBearerToken?: () => Promise<string | null>;
  signedInUser?: {
    uid: string;
    displayName?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
  } | null;
  onRequireSignIn?: (returnUrl: string) => void;
}

export default function WritingChallengesPublicPage({
  slugFromRoute,
  getBearerToken,
  signedInUser,
  onRequireSignIn,
}: WritingChallengesPublicPageProps) {
  const [challenges, setChallenges] = useState<WritingChallengeRecord[]>(() =>
    readPreviewChallenges().filter((c) => c.status !== 'draft'),
  );
  const [selectedSlug, setSelectedSlug] = useState<string>(() => {
    if (slugFromRoute) return slugFromRoute;
    if (typeof window !== 'undefined') {
      const m = window.location.pathname.match(/\/writing-challenges\/([^/]+)/i);
      if (m?.[1]) return decodeURIComponent(m[1]);
    }
    return '';
  });

  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [authorName, setAuthorName] = useState(signedInUser?.displayName || '');
  const [penName, setPenName] = useState('');
  const [phone, setPhone] = useState(signedInUser?.phoneNumber || '');
  const [email, setEmail] = useState(signedInUser?.email || '');
  const [stateName, setStateName] = useState('Rajasthan');
  const [shippingAddress, setShippingAddress] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [joinedSuccess, setJoinedSuccess] = useState(false);

  useEffect(() => {
    if (slugFromRoute !== undefined) {
      setSelectedSlug(slugFromRoute);
    }
  }, [slugFromRoute]);

  useEffect(() => {
    if (!signedInUser) return;
    if (signedInUser.displayName) {
      setAuthorName((prev) => prev || signedInUser.displayName || '');
    }
    if (signedInUser.phoneNumber) {
      setPhone((prev) => prev || signedInUser.phoneNumber || '');
    }
    if (signedInUser.email) {
      setEmail((prev) => prev || signedInUser.email || '');
    }
  }, [signedInUser]);

  useEffect(() => {
    let alive = true;
    fetch('/api/v1/public/writing-challenges', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !Array.isArray(data?.challenges)) return;
        if (data.challenges.length > 0) setChallenges(data.challenges);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const openChallenges = useMemo(
    () => challenges.filter((c) => c.status === 'open'),
    [challenges],
  );
  const pastChallenges = useMemo(
    () => challenges.filter((c) => c.status === 'published'),
    [challenges],
  );

  const focusedChallenge = useMemo(
    () =>
      challenges.find((c) => c.slug === selectedSlug || c.id === joiningId) ??
      openChallenges[0] ??
      null,
    [challenges, selectedSlug, joiningId, openChallenges],
  );

  async function handleOneStepCheckout(e: FormEvent, challenge: WritingChallengeRecord) {
    e.preventDefault();
    setErr('');

    const token = getBearerToken ? await getBearerToken() : null;
    if (!token) {
      const returnPath = `/writing-challenges/${encodeURIComponent(challenge.slug)}`;
      if (onRequireSignIn) {
        onRequireSignIn(returnPath);
      } else {
        window.location.assign(`/login?redirect=${encodeURIComponent(returnPath)}`);
      }
      return;
    }

    setBusy(true);
    try {
      const orderRes = await fetch(
        `/api/v1/challenges/${encodeURIComponent(challenge.id)}/checkout-order`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            authorName: authorName.trim(),
            penName: penName.trim(),
            phone: phone.trim(),
            email: email.trim(),
            state: stateName.trim(),
            shippingAddress: shippingAddress.trim(),
          }),
        },
      );
      const orderBody = await orderRes.json();
      if (!orderRes.ok) {
        throw new Error(orderBody?.error || 'Unable to start challenge registration.');
      }

      if (orderBody.freeJoined) {
        setJoinedSuccess(true);
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const win = window as unknown as {
          Razorpay?: new (opts: Record<string, unknown>) => { open: () => void };
        };
        const openModal = () => {
          if (!win.Razorpay) {
            reject(new Error('Razorpay Checkout could not be initialized.'));
            return;
          }
          const rzp = new win.Razorpay({
            key: orderBody.keyId,
            amount: orderBody.amountPaise,
            currency: orderBody.currency,
            name: 'Astralink Publishing',
            description: `Writing Challenge — ${challenge.title}`,
            order_id: orderBody.orderId,
            prefill: { name: authorName, email, contact: phone },
            theme: { color: '#0A2A66' },
            modal: { ondismiss: () => resolve() },
            handler: (resp: Record<string, string>) => {
              fetch('/api/v1/challenges/checkout-verify', {
                method: 'POST',
                headers: {
                  Authorization: `Bearer ${token}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify(resp),
              })
                .then(async (vRes) => {
                  if (!vRes.ok) throw new Error('Payment verification failed.');
                  setJoinedSuccess(true);
                  resolve();
                })
                .catch((verifyErr) => reject(verifyErr));
            },
          });
          rzp.open();
        };

        if (win.Razorpay) {
          openModal();
          return;
        }
        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.async = true;
        script.onload = openModal;
        script.onerror = () => reject(new Error('Failed to load Razorpay Checkout script.'));
        document.body.appendChild(script);
      });
    } catch (checkoutErr) {
      setErr(
        checkoutErr instanceof Error ? checkoutErr.message : 'Unable to complete registration.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#F7F9FC] px-4 py-10 text-[#0F172A] sm:px-6 lg:py-14">
      <div className="mx-auto max-w-6xl space-y-10">
        <div className="mx-auto max-w-2xl text-center space-y-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EEF3FB] px-3.5 py-1 text-xs font-extrabold uppercase tracking-wider text-[#0A2A66]">
            <Sparkles className="size-3.5 text-[#CE6C2F]" />
            <span>Astralink Writing Challenges &amp; Anthologies</span>
          </span>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
            Publish Together with Fellow Authors
          </h1>
          <p className="text-sm text-[#475569]">
            Participate in themed ISBN book anthologies with transparent publication timelines, printed copies, and QR-verified Co-Author Certificates.
          </p>
        </div>

        {joinedSuccess ? (
          <section className="mx-auto max-w-xl rounded-3xl border border-[#BBF7D0] bg-white p-8 text-center shadow-xl space-y-4">
            <CheckCircle2 className="mx-auto size-12 text-[#166534]" />
            <h2 className="text-xl font-extrabold text-[#0F172A]">
              Your Co-Author Seat is Confirmed!
            </h2>
            <p className="text-sm text-[#475569]">
              Open your dedicated <strong>My Challenges</strong> workspace to submit your write-up, download your GST invoice/receipt, and track publication.
            </p>
            <a
              href="/account/publishing/?section=challenges"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A2A66] px-6 py-3 text-sm font-bold text-white shadow-md hover:bg-[#14377A]"
            >
              <span>Open My Challenges Workspace</span>
              <ArrowRight className="size-4" />
            </a>
          </section>
        ) : (
          <div className="space-y-8">
            {openChallenges.map((ch) => {
              const fee = computeChallengeFeeBreakdown(ch.entryFeePaise, ch.gstMode);
              const isCheckoutOpen =
                joiningId === ch.id || (focusedChallenge?.id === ch.id && Boolean(selectedSlug));

              return (
                <article
                  key={ch.id}
                  className="overflow-hidden rounded-3xl border border-[#DCE4EF] bg-white shadow-md"
                >
                  <div className="grid grid-cols-1 lg:grid-cols-12">
                    {ch.flyerImageUrl && (
                      <div className="bg-[#0A2A66] lg:col-span-4">
                        <img
                          src={ch.flyerImageUrl}
                          alt={ch.title}
                          className="h-full max-h-[420px] w-full object-cover"
                        />
                      </div>
                    )}

                    <div
                      className={`p-6 sm:p-8 space-y-5 ${
                        ch.flyerImageUrl ? 'lg:col-span-8' : 'lg:col-span-12'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                          <span className="rounded-full bg-[#DCFCE7] px-3 py-1 text-[#166534]">
                            Entries Open
                          </span>
                          <span className="rounded-full bg-[#EEF3FB] px-3 py-1 text-[#0A2A66]">
                            {ch.language}
                          </span>
                          <span className="rounded-full bg-[#F1F5F9] px-3 py-1 text-[#334155]">
                            {ch.genre} · Up to {ch.maxWordCount} words
                          </span>
                        </div>
                      </div>

                      <div>
                        <h2 className="text-2xl font-extrabold text-[#0F172A]">{ch.title}</h2>
                        {ch.subtitle && (
                          <p className="mt-1 text-sm text-[#64748B]">{ch.subtitle}</p>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-3 rounded-2xl border border-[#DCE4EF] bg-[#F8FAFC] p-4 text-xs sm:grid-cols-3">
                        <div>
                          <span className="text-[#64748B]">Submission Deadline</span>
                          <div className="mt-0.5 flex items-center gap-1.5 font-bold text-[#0F172A]">
                            <Calendar className="size-3.5 text-[#0A2A66]" />
                            <span>{ch.submissionDeadline}</span>
                          </div>
                        </div>
                        <div>
                          <span className="text-[#64748B]">Expected Book Publication</span>
                          <div className="mt-0.5 flex items-center gap-1.5 font-bold text-[#CE6C2F]">
                            <BookOpen className="size-3.5" />
                            <span>{ch.expectedPublicationDate}</span>
                          </div>
                        </div>
                        <div>
                          <span className="text-[#64748B]">Participation Fee</span>
                          <div className="mt-0.5 text-base font-extrabold text-[#0A2A66] tabular-nums">
                            {ch.entryFeePaise === 0
                              ? 'Free'
                              : `${inr(fee.payableTotalPaise)} (${fee.priceSuffixLabel})`}
                          </div>
                        </div>
                      </div>

                      <div>
                        <div className="mb-2 text-xs font-bold uppercase tracking-wider text-[#0A2A66]">
                          What Every Selected Co-Author Receives
                        </div>
                        <ul className="grid grid-cols-1 gap-2 text-xs text-[#334155] sm:grid-cols-2">
                          {ch.deliverables.map((d) => (
                            <li key={d} className="flex items-start gap-2">
                              <Check className="mt-0.5 size-4 shrink-0 text-[#166534]" />
                              <span>{d}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {!isCheckoutOpen ? (
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EEF2F6] pt-4">
                          <span className="text-xs text-[#64748B]">{ch.rulesAndGuidelines}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setJoiningId(ch.id);
                              setSelectedSlug(ch.slug);
                            }}
                            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-[#0A2A66] px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#14377A] cursor-pointer"
                          >
                            <span>Participate Now</span>
                            <ArrowRight className="size-4" />
                          </button>
                        </div>
                      ) : (
                        <form
                          onSubmit={(e) => void handleOneStepCheckout(e, ch)}
                          className="space-y-4 rounded-2xl border-2 border-[#0A2A66]/25 bg-[#F8FAFC] p-5"
                        >
                          <div className="flex items-center justify-between">
                            <h3 className="text-sm font-extrabold text-[#0A2A66]">
                              1-Step Co-Author Registration &amp; Checkout
                            </h3>
                            <button
                              type="button"
                              onClick={() => {
                                setJoiningId(null);
                                setSelectedSlug('');
                              }}
                              className="text-xs font-semibold text-[#64748B] hover:text-[#0F172A]"
                            >
                              Close
                            </button>
                          </div>

                          {err && (
                            <p
                              role="alert"
                              className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2 text-xs font-semibold text-[#991B1B]"
                            >
                              {err}
                            </p>
                          )}

                          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                            <input
                              type="text"
                              required
                              placeholder="Full Legal Name *"
                              value={authorName}
                              onChange={(e) => setAuthorName(e.target.value)}
                              className="h-11 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-sm"
                            />
                            <input
                              type="text"
                              placeholder="Pen Name (Printed in Book)"
                              value={penName}
                              onChange={(e) => setPenName(e.target.value)}
                              className="h-11 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-sm"
                            />
                            <input
                              type="tel"
                              required
                              placeholder="Mobile / WhatsApp Number *"
                              value={phone}
                              onChange={(e) => setPhone(e.target.value)}
                              className="h-11 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-sm"
                            />
                            <input
                              type="email"
                              required
                              placeholder="Email Address *"
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              className="h-11 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-sm"
                            />
                          </div>

                          {ch.includesPrintCopy && (
                            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                              <input
                                type="text"
                                required
                                placeholder="State (e.g. Rajasthan) *"
                                value={stateName}
                                onChange={(e) => setStateName(e.target.value)}
                                className="h-11 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-sm"
                              />
                              <input
                                type="text"
                                required
                                placeholder="Full Delivery Address with PIN Code (For Book Copy) *"
                                value={shippingAddress}
                                onChange={(e) => setShippingAddress(e.target.value)}
                                className="h-11 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-sm sm:col-span-2"
                              />
                            </div>
                          )}

                          <label className="flex items-start gap-2 text-xs text-[#334155]">
                            <input
                              type="checkbox"
                              required
                              checked={acceptedTerms}
                              onChange={(e) => setAcceptedTerms(e.target.checked)}
                              className="mt-0.5 size-4 accent-[#0A2A66]"
                            />
                            <span>
                              I confirm my submission will be my original literary work and grant Astralink Publishing non-exclusive anthology print &amp; digital publication rights.
                            </span>
                          </label>

                          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3">
                            <div className="text-xs text-[#475569] tabular-nums">
                              Total Payable:{' '}
                              <strong className="text-base font-extrabold text-[#0A2A66]">
                                {ch.entryFeePaise === 0 ? '₹0 (Free)' : inr(fee.payableTotalPaise)}
                              </strong>
                            </div>
                            <button
                              type="submit"
                              disabled={busy || !acceptedTerms}
                              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A2A66] px-6 py-2.5 text-sm font-bold text-white shadow-md hover:bg-[#14377A] cursor-pointer"
                            >
                              <CreditCard className="size-4" />
                              <span>
                                {busy
                                  ? 'Processing…'
                                  : ch.entryFeePaise === 0
                                    ? 'Confirm Free Seat'
                                    : `Pay ${inr(fee.payableTotalPaise)} & Join Challenge`}
                              </span>
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}

            {pastChallenges.length > 0 && (
              <section className="space-y-4 pt-4">
                <h2 className="text-lg font-extrabold text-[#0F172A]">
                  Published Challenge Anthologies
                </h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {pastChallenges.map((pub) => (
                    <div
                      key={pub.id}
                      className="flex flex-col justify-between rounded-2xl border border-[#DCE4EF] bg-white p-5 space-y-3"
                    >
                      <div>
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FB] px-2.5 py-0.5 text-[11px] font-bold text-[#0A2A66]">
                          <Award className="size-3" /> Published Anthology
                        </span>
                        <h3 className="mt-2 font-bold text-[#0F172A]">{pub.title}</h3>
                        {pub.anthologyIsbn && (
                          <p className="mt-1 font-mono text-xs text-[#64748B]">
                            ISBN {pub.anthologyIsbn}
                          </p>
                        )}
                      </div>
                      {pub.liveStoreUrl && (
                        <a
                          href={pub.liveStoreUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0A2A66] hover:underline"
                        >
                          <span>View Published Book</span>
                          <ExternalLink className="size-3.5" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
