import { permanentRedirect } from "next/navigation"

export const dynamic = "force-dynamic"

export default function DesignYourCakeRedirectPage() {
  // Permanent (308): the old address is gone for good, so its search credit should move with it.
  permanentRedirect("/ai-cake-studio")
}
