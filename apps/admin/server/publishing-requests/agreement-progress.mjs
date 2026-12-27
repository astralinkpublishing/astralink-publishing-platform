// Display projection only: payment and workspace authorization stay in the existing services.
export function projectAgreementProgress(doc,status) {
  if(status==='closed') return {milestone:'closed',executionVerified:false};
  if(status==='changes_requested') return {milestone:'review',executionVerified:false};
  if(status==='completed') {
    const verified=doc.agreementExecuted===true &&
      typeof doc.executionVerificationId==='string' && Boolean(doc.executionVerificationId) &&
      typeof doc.executedAgreementRef==='string' && Boolean(doc.executedAgreementRef) &&
      typeof doc.approvedCanonicalSha256==='string' && /^sha256:[a-f0-9]{64}$/.test(doc.approvedCanonicalSha256) &&
      doc.approvedCanonicalSha256===doc.canonicalAgreementSha256 &&
      (doc.executionMethod!=='first_party_electronic_acceptance' ||
        Boolean(doc.firstPartyAuthorSignature?.uid && doc.firstPartyPublisherSignature?.uid &&
          doc.firstPartyAuthorSignature.uid!==doc.firstPartyPublisherSignature.uid && doc.executionArchiveId &&
          doc.firstPartyAuthorSignature.approvedRevision===doc.approvedRevision &&
          doc.firstPartyPublisherSignature.approvedRevision===doc.approvedRevision &&
          doc.firstPartyAuthorSignature.approvedCanonicalSha256===doc.approvedCanonicalSha256 &&
          doc.firstPartyPublisherSignature.approvedCanonicalSha256===doc.approvedCanonicalSha256));
    return verified?{milestone:'signed',executionVerified:true,executionRef:doc.executedAgreementRef}:
      {milestone:'verification_required',executionVerified:false};
  }
  if(status==='ready'||status==='invitation_required') {
    const author=Boolean(doc.firstPartyAuthorSignature?.uid);
    const publisher=Boolean(doc.firstPartyPublisherSignature?.uid);
    return {milestone:author||publisher?'signing':'approved',executionVerified:false,
      ...(author&&!publisher?{awaitingParty:'publisher'}:publisher&&!author?{awaitingParty:'author'}:{})};
  }
  return {milestone:status==='received'?'submitted':'review',executionVerified:false};
}
