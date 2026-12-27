import type { MedusaResponse } from '@medusajs/framework/http'
import type { FirebaseAuthenticatedRequest } from '../../../../middlewares'
// Direct client acceptance metadata is not a canonical executed PPMS agreement.
export async function POST(_req:FirebaseAuthenticatedRequest,res:MedusaResponse):Promise<void>{
 res.status(409).json({error:'Use the canonical publishing agreement service.',code:'canonical_agreement_required'})
}
