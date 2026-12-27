import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {defaultExternalTools, safeHttpsUrl} from '../src/domain/externalTools.ts';
import {PUBLISHING_SUBMENUS} from '../src/app/navigationCatalog.ts';

const ui=(file:string)=>readFileSync(new URL('../src/'+file+'.tsx', import.meta.url),'utf8');

test('daily admin shortcuts and settings keep website and portal but exclude retired apps and sample writes',()=>{
  const shell=ui('app/AdminShell');
  const app=ui('app/App');
  assert.doesNotMatch(shell+app,/Medusa Admin|Open Zoho|Zoho Invoice portal|Load starter sample|seedStarterPpmsWorkspace/);
  assert.ok(shell.includes('Author Portal') && shell.includes('storefrontHref'));
  assert.equal((shell.match(/isolatedPreview\s*\?\s*\[\{\s*(id: 'mod:bookstore'|label: 'Bookstore Manager')/g)??[]).length,2);
  assert.equal(defaultExternalTools.zohoInvoiceUrl,'');
  assert.equal(safeHttpsUrl('javascript:void(0)'),'');
  assert.equal(safeHttpsUrl('https://user:pass@example.test'),'');
  assert.equal(safeHttpsUrl('https://astralink.in'),'https://astralink.in/');
  for (const slug of ['access-firebase','appearance','integrations','submission-policy','publishing-configuration']) {
    assert.ok(PUBLISHING_SUBMENUS.settings?.some(item=>item.slug===slug));
    assert.ok(app.includes("activeTab === '"+slug+"'"));
  }
});

test('staff dashboard retains tasks and makes no promises about third-party billing or stock',()=>{
  const today=ui('features/dashboard/TodayOverview');
  assert.doesNotMatch(today,/quotes\[|quoteIndex|Open module/);
  assert.match(today,/Open \{module.title\}/);
  assert.ok(today.includes('aria-expanded') && today.includes('Escape'));
  const books=ui('features/books/BookStorefrontWorkspace');
  assert.doesNotMatch(books,/syncEditionFromMedusa|Medusa Admin|handleSyncEdition/);
  assert.ok(books.includes('onOpenBook(book.bookId)'));
  const finance=ui('features/finance/FinanceWorkspace');
  const payment=ui('features/finance/components/FinanceRecordWorkspace');
  assert.doesNotMatch(finance+payment,/zohoHref|Configure Zoho|Pending Zoho Books sync/);
  assert.match(payment,/ProjectInvoices/);
  assert.match(payment,/isConnectedAdmin && !isSandbox && hasLegacyPayment/);
  assert.doesNotMatch(ui('features/commercial/components/ConnectedPublishingRequestsView'),/until Zoho Payments is configured/);
});
