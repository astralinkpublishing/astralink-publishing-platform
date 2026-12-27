async function launch(options){
  const {chromium}=await import('playwright');
  return chromium.launch(options);
}

export function launchAgreementChromium(chromiumSandbox,launcher=launch){
  return launcher({headless:true,chromiumSandbox,args:['--disable-dev-shm-usage','--disable-gpu']});
}

// Check the actual hosted runtime before opening storage or syncing an invoice.
// A sandbox failure must never trigger a less restrictive retry.
export async function verifyStagingChromium(launcher){
  const browser=await launchAgreementChromium(true,launcher);
  try{
    const page=await browser.newPage({offline:true,javaScriptEnabled:false});
    const pdf=await page.pdf();
    if(pdf.subarray(0,5).toString()!=='%PDF-')throw Error('Chromium PDF probe failed.');
  }finally{await browser.close();}
}
