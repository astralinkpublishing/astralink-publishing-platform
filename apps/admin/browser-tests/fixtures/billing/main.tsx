import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import BillingWorkspace from '../../../backup/legacy-billing-store/billing/BillingWorkspace';
import { billingSectionFromHash, billingSectionHash, billingSections } from '../../../backup/legacy-billing-store/domain/billingNavigation';
import { createDemoCrm } from '../../../src/features/authors/crmModel';
import { createDemoProjects } from '../../../src/features/projects/projectModel';
import { createDemoBilling } from '../../../src/features/billing/ledgerModel';
import { createExpenseState } from '../../../src/features/billing/expenseModel';
import { createDocumentState } from '../../../src/features/billing/documentModel';
import { createProductMaster } from '../../../src/features/billing/productMaster';
import { createPublisherProfile } from '../../../src/features/billing/publisherProfile';
import { createDemoRoyalties } from '../../../src/features/royalties/royaltyModel';
import '../../../src/styles/workspace.css';
import './fixture.css';

function BillingFixture() {
  const [hash, setHash] = useState(location.hash);
  const [billing, setBilling] = useState(createDemoBilling);
  const [documents, setDocuments] = useState(createDocumentState);
  const [expenses, setExpenses] = useState(createExpenseState);
  const [publisher, setPublisher] = useState(createPublisherProfile);
  const [products, setProducts] = useState(createProductMaster);
  const [authors] = useState(() => createDemoCrm().authors);
  const [projects] = useState(createDemoProjects);
  const [royalties] = useState(createDemoRoyalties);

  useEffect(() => {
    const update = () => setHash(location.hash);
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  const section = billingSectionFromHash(hash);
  const selected = hash.split('/')[2];
  return (
    <main data-theme="classic" className="billing-test-fixture">
      <header><h1>Billing demo fixture</h1></header>
      <nav aria-label="Billing navigation">
        {billingSections.map(item => (
          <button key={item.id} type="button" aria-current={section === item.id ? 'page' : undefined}
            onClick={() => { location.hash = billingSectionHash(item.id); }}>{item.label}</button>
        ))}
      </nav>
      <BillingWorkspace
        section={section}
        onSectionChange={next => { location.hash = billingSectionHash(next); }}
        selected={selected && selected !== 'view' ? selected : ''}
        navigate={id => { location.hash = id ? '/billing/' + id : '/billing'; }}
        state={billing} onChange={setBilling} authors={authors} projects={projects} royalties={royalties}
        expenses={expenses} onExpensesChange={setExpenses} documents={documents} onDocumentsChange={setDocuments}
        publisherProfile={publisher} onPublisherProfileChange={setPublisher}
        productMaster={products} onProductMasterChange={setProducts}
      />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<BillingFixture />);
