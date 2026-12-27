import type {ProjectState} from '../projects/projectModel';
export const expenseCategories=['Printing','Courier','Editing','Design','Marketing','Office','Other'] as const;
export type ExpenseCategory=typeof expenseCategories[number];
export type Vendor={id:string;name:string};
export type Expense={id:string;vendorId:string;projectId:string|null;category:ExpenseCategory;reference:string;description:string;amount:number;date:string;createdAt:string;voidedAt?:string;voidReason?:string};
export type ExpensePayment={id:string;expenseId:string;amount:number;reference:string;at:string};
export type ExpenseState={vendors:Vendor[];expenses:Expense[];payments:ExpensePayment[]};
export function createExpenseState():ExpenseState{return {vendors:[],expenses:[],payments:[]}}
function text(v:string,max:number,label:string){const s=v.trim();if(!s||s.length>max)throw Error('Enter a valid '+label+'.');return s}
function amount(v:number){if(!Number.isSafeInteger(v)||v<1||v>99999999999)throw Error('Invalid amount in paise.');return v}
function time(at:string){if(!Number.isFinite(Date.parse(at)))throw Error('Invalid event time.');return at}
function day(v:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error('Enter a valid bill date.');const d=new Date(v+'T00:00:00Z');if(!Number.isFinite(d.valueOf())||d.toISOString().slice(0,10)!==v)throw Error('Enter a valid bill date.');return v}
function id(prefix:string,ids:string[]){let i=ids.length+1;while(ids.includes(prefix+String(i).padStart(3,'0')))i++;return prefix+String(i).padStart(3,'0')}
export function addVendor(s:ExpenseState,name:string):ExpenseState{const n=text(name,100,'sample vendor name');if(s.vendors.some(v=>v.name.toLowerCase()===n.toLowerCase()))throw Error('Vendor name already exists.');return {...s,vendors:[...s.vendors,{id:id('DEMO-V-',s.vendors.map(v=>v.id)),name:n}]}}
export function addExpense(s:ExpenseState,projects:ProjectState,input:Omit<Expense,'id'|'createdAt'|'voidedAt'|'voidReason'>,at:string):ExpenseState{
 if(!s.vendors.some(v=>v.id===input.vendorId))throw Error('Select a sample vendor.');
 if(input.projectId!==null&&!projects.some(p=>p.id===input.projectId))throw Error('Select an existing demo project or overhead.');
 if(!expenseCategories.includes(input.category))throw Error('Select an expense category.');
 const reference=text(input.reference,100,'invented bill reference');
 if(s.expenses.some(e=>e.vendorId===input.vendorId&&e.reference.toLowerCase()===reference.toLowerCase()))throw Error('This vendor bill reference already exists, including voided records.');
 const e:Expense={id:id('DEMO-EXP-',s.expenses.map(e=>e.id)),vendorId:input.vendorId,projectId:input.projectId,category:input.category,reference,description:text(input.description,160,'description'),amount:amount(input.amount),date:day(input.date),createdAt:time(at)};
 return {...s,expenses:[...s.expenses,e]};
}
export function expenseBalance(s:ExpenseState,e:Expense){const paid=s.payments.filter(p=>p.expenseId===e.id).reduce((n,p)=>n+p.amount,0);return {paid,due:e.voidedAt?0:e.amount-paid,status:e.voidedAt?'Voided':paid===e.amount?'Paid':paid>0?'Part paid':'Unpaid'}}
export function payExpense(s:ExpenseState,expenseId:string,input:{amount:number;reference:string;confirmed:boolean},at:string):ExpenseState{
 const e=s.expenses.find(e=>e.id===expenseId);if(!e||e.voidedAt||!input.confirmed)throw Error('Choose an open expense and confirm the simulated payment.');
 const n=amount(input.amount);if(n>expenseBalance(s,e).due)throw Error('Payment exceeds expense balance.');
 const reference=text(input.reference,100,'invented payment reference');if(s.payments.some(p=>p.reference.toLowerCase()===reference.toLowerCase()))throw Error('Payment reference already exists.');
 return {...s,payments:[...s.payments,{id:id('DEMO-VPAY-',s.payments.map(p=>p.id)),expenseId,amount:n,reference,at:time(at)}]};
}
export function voidExpense(s:ExpenseState,expenseId:string,reason:string,at:string):ExpenseState{const e=s.expenses.find(e=>e.id===expenseId);if(!e||e.voidedAt||expenseBalance(s,e).paid!==0)throw Error('Only an unpaid expense can be voided.');return {...s,expenses:s.expenses.map(x=>x.id===expenseId?{...x,voidedAt:time(at),voidReason:text(reason,250,'void reason')}:x)}}
export function expenseTotals(s:ExpenseState,projectId?:string|null){return s.expenses.filter(e=>!e.voidedAt&&(projectId===undefined||e.projectId===projectId)).reduce((t,e)=>{const b=expenseBalance(s,e);return {cost:t.cost+e.amount,paid:t.paid+b.paid,due:t.due+b.due}},{cost:0,paid:0,due:0})}
