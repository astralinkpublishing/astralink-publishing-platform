import {useState} from 'react';
import {Download} from 'lucide-react';
import type {PdfDocument} from './pdfDocumentModel';
import {downloadDocumentPdf} from './downloadDocumentPdf';
export default function PdfDownload({data,label}:{data:PdfDocument;label:string}){
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 async function run(){setBusy(true);setError('');try{await downloadDocumentPdf(data)}catch{setError('PDF download failed. Try again.')}finally{setBusy(false)}}
 return <span className="pdf-download"><button className="text-link" type="button" disabled={busy} onClick={run}><Download size={16}/>{busy?'Preparing PDF…':label}</button>{error&&<span role="alert">{error}</span>}</span>
}
