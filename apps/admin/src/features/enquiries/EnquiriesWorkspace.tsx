import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Inbox,
  Mail,
  MessageCircle,
  Phone,
  Search,
  Settings2,
} from 'lucide-react';
import { AdminModuleStrip } from '../../components/AdminModuleHeader';
import type {
  EnquirySource,
  EnquiryStatus,
  PlanCatalogConfig,
  WebsiteEnquiryRecord,
} from '../plans/planCatalogModel';
import { Button, Dialog, EmptyState, Input, Select, Status } from '@/design-system';
import type { StatusTone } from '@/design-system';

export interface EnquiriesWorkspaceProps {
  enquiries: readonly WebsiteEnquiryRecord[];
  catalog: PlanCatalogConfig;
  onSaveCatalogSettings: (next: PlanCatalogConfig) => Promise<void> | void;
  onUpdateEnquiry: (
    id: string,
    patch: { status?: EnquiryStatus; staffNotes?: string },
  ) => Promise<void> | void;
}

const SOURCE_LABELS: Record<EnquirySource, string> = {
  free_consultation: 'Free Consultation',
  contact_us: 'Contact Us',
  sample_design: 'Sample Design',
};

function statusTone(status: EnquiryStatus): StatusTone {
  if (status === 'new') return 'warning';
  if (status === 'contacted') return 'info';
  if (status === 'converted') return 'success';
  return 'neutral';
}

function csvCell(val: string): string {
  const s = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replaceAll('"', '""')}"`;
}

export default function EnquiriesWorkspace({
  enquiries,
  catalog,
  onSaveCatalogSettings,
  onUpdateEnquiry,
}: EnquiriesWorkspaceProps) {
  const [sourceTab, setSourceTab] = useState<'all' | EnquirySource>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | EnquiryStatus>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const [routingOpen, setRoutingOpen] = useState(false);
  const [notifyEmail, setNotifyEmail] = useState(catalog.enquiryNotifyEmail);
  const [waNumber, setWaNumber] = useState(catalog.sampleDesignWhatsapp);
  const [savingRouting, setSavingRouting] = useState(false);
  const [notice, setNotice] = useState('');

  const counts = useMemo(
    () => ({
      total: enquiries.length,
      unread: enquiries.filter((e) => e.status === 'new').length,
      contacted: enquiries.filter((e) => e.status === 'contacted').length,
      converted: enquiries.filter((e) => e.status === 'converted').length,
      free_consultation: enquiries.filter((e) => e.source === 'free_consultation').length,
      contact_us: enquiries.filter((e) => e.source === 'contact_us').length,
      sample_design: enquiries.filter((e) => e.source === 'sample_design').length,
    }),
    [enquiries],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...enquiries]
      .filter((item) => {
        if (sourceTab !== 'all' && item.source !== sourceTab) return false;
        if (statusFilter !== 'all' && item.status !== statusFilter) return false;
        if (!q) return true;
        return `${item.id} ${item.name} ${item.phone} ${item.email ?? ''} ${item.bookTitle ?? ''} ${item.message}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [enquiries, sourceTab, statusFilter, query]);

  function exportEnquiriesCsv() {
    const headers = [
      'Enquiry ID',
      'Date',
      'Source Form',
      'Status',
      'Author Name',
      'Phone / WhatsApp',
      'Email',
      'Book Title / Topic',
      'Language / Genre',
      'Message',
      'Email Delivered',
      'Staff Notes',
    ];
    const lines = [
      headers.map(csvCell).join(','),
      ...filtered.map((item) =>
        [
          item.id,
          item.createdAt.slice(0, 16).replace('T', ' '),
          SOURCE_LABELS[item.source] ?? item.source,
          item.status.toUpperCase(),
          item.name,
          item.whatsapp || item.phone,
          item.email || '',
          item.bookTitle || item.subject || '',
          [item.bookLanguage, item.bookGenre].filter(Boolean).join(' / '),
          item.message,
          item.emailDeliveryStatus,
          item.staffNotes || '',
        ]
          .map(csvCell)
          .join(','),
      ),
    ];
    const url = URL.createObjectURL(
      new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = `astralink-enquiries-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleSaveRouting(e: FormEvent) {
    e.preventDefault();
    setSavingRouting(true);
    try {
      await onSaveCatalogSettings({
        ...catalog,
        enquiryNotifyEmail: notifyEmail.trim() || 'astralink@outlook.in',
        sampleDesignWhatsapp: waNumber.replace(/\D/g, '') || '919829000000',
        updatedAt: new Date().toISOString(),
      });
      setRoutingOpen(false);
      setNotice('Enquiry notification email & WhatsApp Sample Design number updated.');
    } finally {
      setSavingRouting(false);
    }
  }

  return (
    <div className="space-y-5 pb-8">
      {/* 1. 4-KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: 'Total Enquiries', value: counts.total, color: 'text-[#0F172A]' },
          { label: 'New (Unread)', value: counts.unread, color: 'text-[#AD5528]' },
          { label: 'Contacted', value: counts.contacted, color: 'text-[#0A2A66]' },
          { label: 'Converted to Author', value: counts.converted, color: 'text-[#166534]' },
        ].map((k) => (
          <div
            key={k.label}
            className="rounded-2xl border border-[#DCE4EF] bg-white px-4 py-4 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.05)]"
          >
            <div className="text-xs font-medium text-[#64748B]">{k.label}</div>
            <div className={`mt-1 text-2xl font-bold tabular-nums ${k.color}`}>{k.value}</div>
          </div>
        ))}
      </div>

      {/* 2. Source Form Filter Pill Strip */}
      <AdminModuleStrip
        ariaLabel="Filter website enquiries by form"
        tabs={[
          {
            id: 'all',
            label: 'All Enquiries',
            count: counts.total,
            active: sourceTab === 'all',
            onSelect: () => setSourceTab('all'),
          },
          {
            id: 'free_consultation',
            label: 'Free Consultation',
            count: counts.free_consultation,
            active: sourceTab === 'free_consultation',
            onSelect: () => setSourceTab('free_consultation'),
          },
          {
            id: 'contact_us',
            label: 'Contact Us',
            count: counts.contact_us,
            active: sourceTab === 'contact_us',
            onSelect: () => setSourceTab('contact_us'),
          },
          {
            id: 'sample_design',
            label: 'Sample Design',
            count: counts.sample_design,
            active: sourceTab === 'sample_design',
            onSelect: () => setSourceTab('sample_design'),
          },
        ]}
        actions={
          <>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              leadingIcon={<Settings2 className="size-3.5" />}
              onClick={() => {
                setNotifyEmail(catalog.enquiryNotifyEmail);
                setWaNumber(catalog.sampleDesignWhatsapp);
                setRoutingOpen(true);
              }}
            >
              Email &amp; WhatsApp Setup
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              leadingIcon={<Download className="size-3.5" />}
              onClick={exportEnquiriesCsv}
            >
              Export CSV
            </Button>
          </>
        }
      />

      {notice && (
        <p
          role="status"
          className="flex items-center gap-1.5 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-4 py-3 text-xs font-semibold text-[#166534]"
        >
          <CheckCircle2 className="size-4 shrink-0" />
          <span>{notice}</span>
        </p>
      )}

      {/* 3. Enquiries Inbox Card */}
      <section className="overflow-hidden rounded-2xl border border-[#DCE4EF] bg-white shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4EF] bg-[#EEF3FB] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-7 place-items-center rounded-lg bg-[#0A2A66] text-white">
              <Inbox className="size-4" />
            </span>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              First-Party Website Enquiries
            </h2>
          </div>
          <span className="text-xs text-[#475569]">
            Instant Email Routing: <strong>{catalog.enquiryNotifyEmail}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-b border-[#EEF2F6] bg-[#FAFBFD] px-5 py-3">
          <div className="min-w-[220px] flex-1">
            <Input
              aria-label="Search enquiries"
              placeholder="Search name, phone, email, book title, or message…"
              leadingIcon={<Search className="size-3.5" />}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="w-40">
            <Select
              aria-label="Filter enquiry status"
              value={statusFilter}
              onValueChange={(v) => setStatusFilter(v as 'all' | EnquiryStatus)}
              options={[
                { value: 'all', label: 'All Statuses' },
                { value: 'new', label: 'New (Unread)' },
                { value: 'contacted', label: 'Contacted' },
                { value: 'converted', label: 'Converted' },
                { value: 'closed', label: 'Closed' },
              ]}
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={<Inbox className="size-4" />}
              title="No enquiries in this view yet"
            />
          </div>
        ) : (
          <ul className="divide-y divide-[#EEF2F6]">
            {filtered.map((item) => {
              const digits = (item.whatsapp || item.phone || '').replace(/\D/g, '');
              const waHref = digits
                ? `https://wa.me/${digits.length === 10 ? `91${digits}` : digits}`
                : '';
              const noteVal = noteDrafts[item.id] ?? item.staffNotes ?? '';

              return (
                <li key={item.id} className="space-y-3 px-5 py-4 hover:bg-[#FAFBFD]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-sm font-bold text-[#0F172A]">{item.name}</strong>
                        <span className="rounded-full bg-[#EEF3FB] px-2.5 py-0.5 text-[11px] font-semibold text-[#0A2A66]">
                          {SOURCE_LABELS[item.source] ?? item.source}
                        </span>
                        <Status
                          tone={statusTone(item.status)}
                          label={item.status.toUpperCase()}
                        />
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                          <Mail className="size-3 text-[#166534]" />
                          {item.emailDeliveryStatus === 'sent'
                            ? 'Email Sent ✓'
                            : 'Saved & Queued'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
                        <span>{new Date(item.createdAt).toLocaleString('en-IN')}</span>
                        {item.phone && <span>· {item.phone}</span>}
                        {item.email && <span>· {item.email}</span>}
                        {(item.bookTitle || item.bookLanguage || item.bookGenre) && (
                          <span className="font-medium text-[#334155]">
                            · {[item.bookTitle, item.bookLanguage, item.bookGenre]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        )}
                      </div>

                      {item.message && (
                        <p className="mt-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs leading-relaxed text-[#0F172A]">
                          {item.message}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {item.phone && (
                        <a
                          href={`tel:${item.phone}`}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                        >
                          <Phone className="size-3.5 text-[#0A2A66]" />
                          <span>Call</span>
                        </a>
                      )}
                      {waHref && (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#BBF7D0] bg-[#ECFDF5] px-3 text-xs font-semibold text-[#166534] hover:bg-[#DCFCE7]"
                        >
                          <MessageCircle className="size-3.5" />
                          <span>WhatsApp</span>
                          <ExternalLink className="size-3" />
                        </a>
                      )}

                      <div className="w-36">
                        <Select
                          aria-label={`Status for ${item.name}`}
                          value={item.status}
                          onValueChange={async (next) => {
                            setBusyId(item.id);
                            try {
                              await onUpdateEnquiry(item.id, { status: next as EnquiryStatus });
                            } finally {
                              setBusyId('');
                            }
                          }}
                          options={[
                            { value: 'new', label: 'New' },
                            { value: 'contacted', label: 'Contacted' },
                            { value: 'converted', label: 'Converted' },
                            { value: 'closed', label: 'Closed' },
                          ]}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      placeholder="Add internal follow-up note…"
                      value={noteVal}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      className="h-8 min-w-[200px] flex-1 rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs text-[#0F172A] focus:border-[#0A2A66] focus:outline-none"
                    />
                    {noteDrafts[item.id] !== undefined &&
                      noteDrafts[item.id] !== (item.staffNotes ?? '') && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          loading={busyId === item.id}
                          onClick={async () => {
                            setBusyId(item.id);
                            try {
                              await onUpdateEnquiry(item.id, { staffNotes: noteVal });
                            } finally {
                              setBusyId('');
                            }
                          }}
                        >
                          Save Note
                        </Button>
                      )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Dialog
        open={routingOpen}
        onOpenChange={setRoutingOpen}
        title="Enquiry Email & Sample Design WhatsApp"
        maxWidth="sm"
      >
        <form onSubmit={(e) => void handleSaveRouting(e)} className="space-y-4">
          <Input
            label="Notification Inbox Email (Receives every enquiry)"
            type="email"
            required
            value={notifyEmail}
            onChange={(e) => setNotifyEmail(e.target.value)}
            placeholder="astralink@outlook.in"
          />
          <Input
            label="Sample Design WhatsApp Number (With Country Code)"
            required
            value={waNumber}
            onChange={(e) => setWaNumber(e.target.value)}
            placeholder="919829000000"
          />
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setRoutingOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" loading={savingRouting}>
              Save Settings
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
