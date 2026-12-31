import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
// A copy from a bulleted list can include the list marker before the public key.
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  ?.trim()
  .replace(/^-\s+(?=sb_publishable_)/, '')

// ?p=2 gives a tab its own player, to test several players on one computer.
const slot = new URLSearchParams(window.location.search).get('p') || ''
export const storageSuffix = slot ? `-${slot}` : ''

export const supabase =
  supabaseUrl && supabasePublishableKey
    ? createClient(supabaseUrl, supabasePublishableKey, {
        auth: { persistSession: true, autoRefreshToken: true, storageKey: `directeur-auth${storageSuffix}` },
      })
    : null
