// Spec 23 Notifications Platform. Server-only: every module here uses the
// service-role Supabase client. Features import notify() from here.
export { notify, type NotifyInput, type NotifyResult, type Recipient } from './notify'
export { dispatchDeliveries } from './dispatch'
export { checkDeliveryHealth, raiseOpsAlert } from './ops'
export { REGISTRY, getEventDef, type EventKey, type EventPayloads } from './registry'
export { CATEGORIES, categoriesForRole, type CategoryKey, type Channel } from './categories'
