export function nextInstallment(rows: unknown, outstanding: number) {
  if (!Number.isSafeInteger(outstanding) || !Array.isArray(rows) || outstanding <= 0) return;
  const row = rows.filter(r => r && Number.isSafeInteger(r.amountPaise) && Number.isSafeInteger(r.paidPaise) &&
    r.paidPaise >= 0 && r.amountPaise > r.paidPaise && typeof r.dueDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(r.dueDate)).sort((a,b) => a.dueDate.localeCompare(b.dueDate))[0];
  if (!row || row.amountPaise - row.paidPaise > outstanding) return;
  const date = new Date(row.dueDate + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== row.dueDate) return;
  return { amountPaise: row.amountPaise - row.paidPaise,
    date: date.toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric', timeZone:'UTC' }) };
}
