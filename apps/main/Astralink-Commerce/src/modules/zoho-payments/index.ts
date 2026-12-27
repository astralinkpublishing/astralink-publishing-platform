import { ModuleProvider, Modules } from '@medusajs/framework/utils'
import ZohoPaymentsProviderService from './service'

export default ModuleProvider(Modules.PAYMENT, {
  services: [ZohoPaymentsProviderService],
})
