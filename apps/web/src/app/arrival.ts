import { count, readArrival } from '../lib/usage'

// Imported before the router, which reads the address as soon as it is created.
readArrival()
window.addEventListener('appinstalled', () => count({ event: 'install', detail: 'installed' }))
