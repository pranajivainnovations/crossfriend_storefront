"use client"

import DesignLightbox from "./design-lightbox"

import Image from "next/image"
import { useEffect, useMemo, useRef, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import type { Customer } from "@medusajs/medusa"
import type { GeneratedDesign } from "../types"
import {
  MOCK_GENERATED_DESIGNS,
  PROMPT_TEMPLATES,
  CF_OCCASION_MESSAGES,
  TIER_DEFAULT_WEIGHT,
} from "../data/mock-data"
import PriceEstimator from "./price-estimator"
import MobileOtpAuth from "@modules/common/components/mobile-otp-auth"
import BakerFinder from "./baker-finder"
import PromptReveal from "./prompt-reveal"
import StudioProgressRail, { type StudioStep } from "./studio-progress-rail"
import RefineRequest from "./refine-request"
import ShareToCommunityToggle, { GALLERY_DISCLOSURE } from "./share-to-community-toggle"
import PushOptIn from "@modules/common/components/push-opt-in"
import {
  designFileName,
  designImageProxyUrl,
  designPageUrl,
  designShareText,
  fetchDesignImageFile,
  shareDesign,
  type ShareableDesign,
} from "@lib/util/design-share"
import {
  fetchAiCakeConstraints,
  type ConstraintState,
  type SavedAiCakeProduct,
} from "../actions"
import StudioOptionPills, { type OptionConstraint } from "./studio-option-pills"
import {
  generateCakeDesigns,
  uploadReferenceImage,
  MAX_UPLOAD_MB,
  MAX_UPLOAD_BYTES,
  type ReferencePurpose,
} from "@lib/data/ai-studio"
import { track } from "@lib/analytics"

const FREE_ATTEMPTS_LIMIT = 3

/** Where this browser remembers the designs it generated, and for how long. See the restore effect. */
const DESIGNS_STORAGE_KEY = "cf-ai-studio-designs"
const DESIGNS_TTL_MS = 24 * 60 * 60 * 1000

// ─── AI model picker — config-driven ────────────────────────────────────────
//
// The actual list (which models show, which is default) comes from
// aiImageModels.options in ai-cake-studio-config.json, fetched at runtime —
// so enabling/disabling a model (e.g. re-enabling Gemini later) or adding a
// second model from the same provider is a config edit, not a code change.
// This constant is only the fallback used before that fetch resolves (or if
// it fails), so it must mirror the config file's shape and intent.
type AiModelOption = {
  id: string
  provider: string
  model: string
  label: string
  hint: string
  enabled: boolean
  default?: boolean
}

const FALLBACK_AI_MODEL_OPTIONS: AiModelOption[] = [
  { id: "openai-gpt-image-2", provider: "openai", model: "gpt-image-2", label: "GPT Image", hint: "Best for on-cake text & detailed, multi-element scenes", enabled: true, default: true },
  { id: "replicate-flux", provider: "replicate", model: "black-forest-labs/flux-1.1-pro", label: "FLUX", hint: "Fast, photorealistic bakery-style shots", enabled: true },
  { id: "gemini-2.5-flash-image", provider: "gemini", model: "gemini-2.5-flash-image", label: "Gemini", hint: "Detailed, multi-element scenes", enabled: false },
]

function pickDefaultModelId(options: AiModelOption[]): string {
  return (
    options.find((o) => o.enabled && o.default)?.id ??
    options.find((o) => o.enabled)?.id ??
    options[0]?.id ??
    ""
  )
}

// Mock designs are only used when explicitly enabled (local dev) so that we
// never hit the paid AI provider by accident. Unset/false in every deployed
// environment calls the real Medusa backend via /api/ai-studio/generate.
/** Remembers that this browser's customer chose to share to the gallery. */
const SHARE_PREF_KEY = "cf_studio_share_gallery"

const USE_MOCK_AI_STUDIO = process.env.NEXT_PUBLIC_USE_MOCK_AI_STUDIO === "true"

// ─── Types ─────────────────────────────────────────────────────────────────

type BuilderOption = { value: string; label: string; emoji?: string; serves?: string }

type StudioSelectors = {
  occasions: BuilderOption[]
  flavors: BuilderOption[]
  styles: BuilderOption[]
  weights?: BuilderOption[]
  tiers?: BuilderOption[]
}

type SelectorState = {
  style: string
  occasion: string
  flavor: string
  tiers: string
  shape: string
  color: string
  cakeMessage: string
  /** Doesn't affect the AI-generated image — only carried along as the Price Estimator's starting
   * weight once a design is accepted (see initialWeight on PriceEstimator), same handoff pattern as
   * tiers/shape/flavor. Kept here (rather than only in the Price Estimator) because it's one of the
   * few fields that determines the actual size of the cake, so customers expect to set it early. */
  weight: string
}

/** Handoff payload for "Use this cake" — from either the showcase gallery
 * (cross-page, via sessionStorage) or the compact community section
 * (same-page, via CustomEvent). Adopts an already-generated design directly,
 * skipping the prompt/generate step entirely. */
type UseCakePayload = {
  id: string
  imageUrl: string
  style: string
  occasion: string
  flavor: string
  prompt: string
  compiledPrompt?: string
  /**
   * The physical spec the image actually depicts. Optional because designs generated before these
   * were recorded genuinely don't know — those keep the studio's defaults rather than being assigned
   * a size nobody chose. Without these, adopting a 3-tier showcase cake priced it as whatever weight
   * happened to be selected, so the picture, the quote and the cart could all disagree.
   */
  weight?: string
  tiers?: string
  shape?: string
}

/** "Use this prompt" handoff — style/occasion/flavor are optional since older
 * payloads (or a malformed one) might only carry the prompt text. */
type UsePromptPayload = {
  prompt: string
  style?: string
  occasion?: string
  flavor?: string
}

type Props = {
  customer: Omit<Customer, "password_hash"> | null
}

// ─── Zodiac helper ────────────────────────────────────────────────────────

type ZodiacInfo = { sign: string; emoji: string; suggestion: string }

function getZodiac(dob: string): ZodiacInfo | null {
  if (!dob) return null
  const d = new Date(dob)
  if (isNaN(d.getTime())) return null
  const m = d.getMonth() + 1
  const day = d.getDate()

  if ((m === 3 && day >= 21) || (m === 4 && day <= 19))
    return { sign: "Aries", emoji: "♈", suggestion: "Bold reds, energetic geometric patterns, fire-inspired accents" }
  if ((m === 4 && day >= 20) || (m === 5 && day <= 20))
    return { sign: "Taurus", emoji: "♉", suggestion: "Rich earth tones, lush floral accents, soft greens" }
  if ((m === 5 && day >= 21) || (m === 6 && day <= 20))
    return { sign: "Gemini", emoji: "♊", suggestion: "Dual-tone tiers, playful contrasts, light and airy design" }
  if ((m === 6 && day >= 21) || (m === 7 && day <= 22))
    return { sign: "Cancer", emoji: "♋", suggestion: "Soft silvers, pearl whites, moonlit shimmer details" }
  if ((m === 7 && day >= 23) || (m === 8 && day <= 22))
    return { sign: "Leo", emoji: "♌", suggestion: "Gold leafing, regal sunburst patterns, crown toppers" }
  if ((m === 8 && day >= 23) || (m === 9 && day <= 22))
    return { sign: "Virgo", emoji: "♍", suggestion: "Minimalist clean lines, botanical greens, precise sugar florals" }
  if ((m === 9 && day >= 23) || (m === 10 && day <= 22))
    return { sign: "Libra", emoji: "♎", suggestion: "Balanced symmetry, rose pinks, elegant pearl details" }
  if ((m === 10 && day >= 23) || (m === 11 && day <= 21))
    return { sign: "Scorpio", emoji: "♏", suggestion: "Deep purples, mystical dark florals, silver moon accents" }
  if ((m === 11 && day >= 22) || (m === 12 && day <= 21))
    return { sign: "Sagittarius", emoji: "♐", suggestion: "Adventurous geometric patterns, vibrant multicolour tiers" }
  if ((m === 12 && day >= 22) || (m === 1 && day <= 19))
    return { sign: "Capricorn", emoji: "♑", suggestion: "Sophisticated dark tones, structured tiers, gold accents" }
  if ((m === 1 && day >= 20) || (m === 2 && day <= 18))
    return { sign: "Aquarius", emoji: "♒", suggestion: "Electric blues, abstract art, futuristic unique shapes" }
  return { sign: "Pisces", emoji: "♓", suggestion: "Dreamy pastels, ocean-inspired waves, ethereal shimmer" }
}

/** Age from an actual birthdate — only meaningful when the customer gave their own DOB. */
function computeAge(dob: string): number | null {
  if (!dob) return null
  const birth = new Date(dob)
  if (isNaN(birth.getTime())) return null

  const today = new Date()
  let age = today.getFullYear() - birth.getFullYear()
  const hasHadBirthdayThisYear =
    today.getMonth() > birth.getMonth() ||
    (today.getMonth() === birth.getMonth() && today.getDate() >= birth.getDate())
  if (!hasHadBirthdayThisYear) age--

  return age >= 0 ? age : null
}

// ─── Fallback selectors ──────────────────────────────────────────────────

const FALLBACK_SELECTORS: StudioSelectors = {
  occasions: [
    { value: "Birthday", label: "Birthday", emoji: "🎂" },
    { value: "Anniversary", label: "Anniversary", emoji: "💍" },
    { value: "Wedding", label: "Wedding", emoji: "👰" },
    { value: "Festival", label: "Festival", emoji: "🎪" },
    { value: "Kids", label: "Kids Party", emoji: "👶" },
    { value: "Special", label: "Special", emoji: "🎁" },
  ],
  flavors: [
    { value: "Chocolate", label: "Chocolate", emoji: "🍫" },
    { value: "Vanilla", label: "Vanilla", emoji: "🍦" },
    { value: "Red Velvet", label: "Red Velvet", emoji: "❤️" },
    { value: "Strawberry", label: "Strawberry", emoji: "🍓" },
    { value: "Butterscotch", label: "Butterscotch", emoji: "🧈" },
    { value: "Caramel", label: "Caramel", emoji: "🍮" },
    { value: "Mango", label: "Mango", emoji: "🥭" },
    { value: "Blueberry", label: "Blueberry", emoji: "🫐" },
  ],
  styles: [
    { value: "Realistic", label: "Realistic", emoji: "🎂" },
    { value: "Cartoon", label: "Cartoon", emoji: "🎨" },
    { value: "Luxury", label: "Luxury", emoji: "✨" },
    { value: "Minimal", label: "Minimal", emoji: "🤍" },
    { value: "3D Sculpted", label: "3D Sculpted", emoji: "🏆" },
    { value: "Wedding", label: "Wedding", emoji: "💍" },
    { value: "Kids", label: "Kids", emoji: "🎠" },
  ],
  // Values match the Price Estimator's weight options exactly (no "kg" suffix — these are the same
  // keys pricing.baseByWeight is looked up by) since this selection is carried straight into that
  // panel's initial weight.
  weights: [
    { value: "0.5", label: "0.5 kg", serves: "4-6" },
    { value: "1", label: "1 kg", serves: "8-10" },
    { value: "1.5", label: "1.5 kg", serves: "12-15" },
    { value: "2", label: "2 kg", serves: "16-20" },
    { value: "2.5", label: "2.5 kg", serves: "20-25" },
    { value: "3", label: "3 kg", serves: "25-30" },
    { value: "4", label: "4 kg", serves: "30-40" },
    { value: "5", label: "5 kg", serves: "40-50" },
  ],
  tiers: [
    { value: "1", label: "Single", emoji: "1️⃣" },
    { value: "2", label: "Two Tier", emoji: "2️⃣" },
    { value: "3", label: "Three Tier", emoji: "3️⃣" },
    { value: "4", label: "Four Tier", emoji: "4️⃣" },
  ],
}

const SHAPE_OPTIONS: BuilderOption[] = [
  { value: "Round", label: "Round", emoji: "⭕" },
  { value: "Square", label: "Square", emoji: "⬜" },
  { value: "Heart", label: "Heart", emoji: "💗" },
  { value: "Oval", label: "Oval", emoji: "🥚" },
]


const COLOR_OPTIONS: BuilderOption[] = [
  { value: "Pink", label: "Pink", emoji: "🩷" },
  { value: "Blue", label: "Blue", emoji: "💙" },
  { value: "White", label: "White", emoji: "🤍" },
  { value: "Gold", label: "Gold", emoji: "✨" },
  { value: "Black", label: "Black", emoji: "🖤" },
  { value: "Pastel", label: "Pastel", emoji: "🌸" },
  { value: "Rainbow", label: "Rainbow", emoji: "🌈" },
  { value: "No preference", label: "Any", emoji: "🎨" },
]

// ─── Sub-components ────────────────────────────────────────────────────────

function EmptyCreationsPanel() {
  return (
    <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-cf-purple-200 bg-cf-purple-50/30 p-6 text-center">
      <span className="text-5xl text-cf-purple-500">🎂</span>
      <p className="text-sm font-semibold text-slate-600">Your generated designs will appear here</p>
      <p className="text-xs text-slate-400">Describe your cake and hit Generate</p>
    </div>
  )
}

const CAKE_BUILDING_PHRASES = [
  "Whisking the batter...",
  "Baking the layers...",
  "Adding the frosting...",
  "Piping the details...",
  "Final touches...",
]

/**
 * Lightweight "building a cake" indicator shown while generating — tiers pop
 * in one by one (looping) with a bobbing candle and rotating status text, so
 * a wait doesn't read as "nothing is happening." Pure CSS transforms via
 * framer-motion, no images/video.
 */
function CakeBuildingAnimation({ compact = false }: { compact?: boolean }) {
  const [phraseIndex, setPhraseIndex] = useState(0)

  useEffect(() => {
    const id = setInterval(() => {
      setPhraseIndex((i) => (i + 1) % CAKE_BUILDING_PHRASES.length)
    }, 1600)
    return () => clearInterval(id)
  }, [])

  const tiers = [
    { w: "w-24", color: "bg-amber-200" },
    { w: "w-20", color: "bg-pink-200" },
    { w: "w-14", color: "bg-cf-purple-300" },
  ]

  return (
    <div
      className={`flex h-48 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-cf-purple-200 bg-cf-purple-50/40 ${
        compact ? "px-2" : "px-4"
      }`}
    >
      <div className="flex flex-col-reverse items-center gap-1">
        {tiers.map((tier, i) => (
          <motion.div
            key={i}
            className={`h-4 ${tier.w} rounded-md ${tier.color} shadow-sm`}
            initial={{ scaleX: 0, opacity: 0 }}
            animate={{ scaleX: 1, opacity: 1 }}
            transition={{
              duration: 0.5,
              delay: i * 0.3,
              repeat: Infinity,
              repeatDelay: 1.1,
              repeatType: "reverse",
            }}
          />
        ))}
        <motion.span
          className="text-lg"
          animate={{ y: [0, -3, 0] }}
          transition={{ duration: 1, repeat: Infinity, ease: "easeInOut" }}
        >
          🕯️
        </motion.span>
      </div>
      <p className="text-center text-xs font-semibold text-cf-purple-500">
        {CAKE_BUILDING_PHRASES[phraseIndex]}
      </p>
    </div>
  )
}

function DesignCard({
  design,
  selected,
  onExpand,
  onVisibilityChange,
}: {
  design: GeneratedDesign
  selected: boolean
  onExpand: (e: React.MouseEvent) => void
  onVisibilityChange?: (designId: string, isPublic: boolean) => void
}) {
  const hasImage = Boolean(design.imageUrl)

  return (
    <div
      className={`overflow-hidden rounded-xl border bg-white transition ${
        selected ? "border-cf-purple-400 ring-2 ring-cf-purple-300 shadow-sm" : "border-cf-purple-100"
      }`}
    >
      <div className="relative">
        {hasImage ? (
          // next/image, not a plain <img> — the generated designs are ~1.7MB full-resolution PNGs
          // straight off S3, and this card renders them into a 160px-tall thumbnail. Going through
          // the image optimizer serves an appropriately-sized AVIF/WebP instead, which is the
          // difference between a few KB and several MB per generated design on this screen.
          <div className="relative h-40 w-full">
            <Image
              src={design.imageUrl!}
              alt={design.title}
              fill
              sizes="(max-width: 640px) 100vw, 33vw"
              className="object-cover"
            />
          </div>
        ) : (
          <div className={`h-28 w-full bg-gradient-to-br ${design.gradient}`} />
        )}

        <button
          type="button"
          onClick={onExpand}
          className="absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm transition hover:bg-black/70 hover:scale-110"
          title="View full size"
        >
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
            <path d="M13.28 7.78l3.22-3.22v2.69a.75.75 0 001.5 0v-4.5a.75.75 0 00-.75-.75h-4.5a.75.75 0 000 1.5h2.69l-3.22 3.22a.75.75 0 001.06 1.06zM2 17.25v-4.5a.75.75 0 011.5 0v2.69l3.22-3.22a.75.75 0 011.06 1.06L4.56 16.5h2.69a.75.75 0 010 1.5h-4.5a.75.75 0 01-.75-.75z" />
          </svg>
        </button>

        {selected && (
          <div className="absolute top-2 left-2 flex h-6 w-6 items-center justify-center rounded-full bg-cf-purple-600 text-white shadow">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
              <path fillRule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clipRule="evenodd" />
            </svg>
          </div>
        )}
      </div>

      <div className="p-3">
        <h4 className="text-sm font-semibold text-slate-900">{design.title}</h4>
        <p className="mt-1 line-clamp-2 text-xs text-slate-500">{design.description}</p>
        {/* Designs are private now; this is how a customer chooses to publish one. Only renders for
            designs that exist server-side — a locally-generated card has nothing to toggle yet. */}
        {/* Only for the customer's own designs. A design adopted from the gallery is someone
            else's: it is public already and this customer can't change it. */}
        {!design.id.startsWith("showcase-") && (
          <ShareToCommunityToggle
            designId={design.designId}
            initialIsPublic={design.isPublic === true}
            onVisibilityChange={onVisibilityChange}
          />
        )}
      </div>
    </div>
  )
}

function AttemptsBadge({ attemptsLeft }: { attemptsLeft: number }) {
  if (attemptsLeft <= 0) return null
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-cf-purple-50 px-3 py-1 text-xs font-semibold text-cf-purple-700 ring-1 ring-cf-purple-200">
      ✨ {attemptsLeft} free attempt{attemptsLeft !== 1 ? "s" : ""} remaining
    </span>
  )
}

function ExhaustedBanner() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3"
    >
      <p className="text-sm font-semibold text-amber-800">You have used all your free attempts</p>
      <p className="mt-1 text-xs text-amber-700">Place a custom cake order to unlock more attempts.</p>
    </motion.div>
  )
}

/** Reusable pill selector row */
/**
 * Thin wrapper over the shared StudioOptionPills so this file's existing call sites keep their shape
 * while gaining per-option constraint state. Pass `constraints` for any attribute the rules engine
 * knows about; omit it for the ones it doesn't (colour, AI model).
 */
function PillSelector({
  options,
  value,
  onChange,
  disabled,
  size = "normal",
  constraints,
}: {
  options: BuilderOption[]
  value: string
  onChange: (v: string) => void
  disabled?: boolean
  size?: "normal" | "small"
  constraints?: Map<string, OptionConstraint>
}) {
  return (
    <StudioOptionPills
      options={options}
      value={value}
      onChange={onChange}
      disabled={disabled}
      size={size}
      constraints={constraints}
    />
  )
}

// ─── Main component ────────────────────────────────────────────────────────

export default function AiStudioSection({ customer }: Props) {
  const isLoggedIn = Boolean(customer)

  const [selectors, setSelectors] = useState<StudioSelectors>(FALLBACK_SELECTORS)
  const [prompt, setPrompt] = useState("")
  // The template a chip is offering to load while the box already has text. Held here until the
  // customer decides, so the choice can be made inline instead of through a modal browser dialog.
  const [pendingTemplate, setPendingTemplate] = useState<string | null>(null)
  // True once the customer has picked their own style/occasion/flavor. Adopting a showcase cake only
  // needs to ask about overwriting these when there's something of theirs to overwrite — asking when
  // the form is still at its defaults would be a pointless interruption.
  const [settingsTouched, setSettingsTouched] = useState(false)
  // A showcase cake's settings, waiting on that decision.
  const [pendingCakeSettings, setPendingCakeSettings] = useState<
    { style: string; occasion: string; flavor: string } | null
  >(null)
  // Live option validity from the constraints engine, so impossible combinations are visibly closed
  // off while designing rather than discovered at the price step.
  const [constraints, setConstraints] = useState<ConstraintState | null>(null)

  // Reference image upload — optional, stands in for (or supplements) the
  // typed prompt. Uploads immediately on file select; purpose is fixed on
  // the upload itself, so changing it after a file's already picked
  // re-uploads with the new purpose rather than letting the two disagree.
  const [referenceFile, setReferenceFile] = useState<File | null>(null)
  const [referencePreviewUrl, setReferencePreviewUrl] = useState<string | null>(null)
  const [referencePurpose, setReferencePurpose] = useState<"theme_reference" | "recreate_cake" | "photo_cake">("theme_reference")
  const [referenceUploadId, setReferenceUploadId] = useState<string | null>(null)
  const [referenceUploading, setReferenceUploading] = useState(false)
  const [referenceUploadError, setReferenceUploadError] = useState<string | null>(null)

  const [aiModelOptions, setAiModelOptions] = useState<AiModelOption[]>(FALLBACK_AI_MODEL_OPTIONS)
  const [aiModelId, setAiModelId] = useState<string>(() => pickDefaultModelId(FALLBACK_AI_MODEL_OPTIONS))
  const [sel, setSel] = useState<SelectorState>({
    style: FALLBACK_SELECTORS.styles[0].value,
    occasion: FALLBACK_SELECTORS.occasions[0].value,
    flavor: FALLBACK_SELECTORS.flavors[0].value,
    tiers: "1",
    shape: "Round",
    color: "No preference",
    cakeMessage: "",
    weight: "1",
  })

  /* ?occasion=birthday (from an occasion or empty shop page) preselects that occasion. Read once on
     mount from window.location rather than useSearchParams, which would need a Suspense boundary
     around this whole section; only values the Studio already offers are accepted. */
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("occasion")?.trim().toLowerCase()
    if (!wanted) return
    const match = FALLBACK_SELECTORS.occasions.find((o) => o.value.toLowerCase() === wanted)
    if (match) setSel((prev) => ({ ...prev, occasion: match.value }))
  }, [])

  // Progressive disclosure — Weight/Tiers/Shape/Message stay visible (the fields that matter most,
  // or that most people actually want to change), everything else collapses under its own toggle so
  // the form doesn't open as one long scroll of pill rows.
  const [showMore, setShowMore] = useState(false)
  const [showExtras, setShowExtras] = useState(false)

  // DOB + horoscope — always included in generation (no opt-in checkbox);
  // falls back to today's seasonal sign when no birthday is given. Today's
  // date is always valid, so the fallback getZodiac() call can never be null.
  const [dob, setDob] = useState("")
  const todayStr = useMemo(() => new Date().toISOString().split("T")[0], [])
  const zodiac = useMemo(() => getZodiac(dob), [dob])
  const effectiveZodiac = useMemo(() => zodiac ?? getZodiac(todayStr)!, [zodiac, todayStr])
  // Only meaningful for a real birthdate — never derived from the fallback date.
  const age = useMemo(() => computeAge(dob), [dob])
  const [horoscopeQuote, setHoroscopeQuote] = useState<string | null>(null)

  // Generation state
  const [generating, setGenerating] = useState(false)
  const [generated, setGenerated] = useState(false)
  const [selectedDesignId, setSelectedDesignId] = useState<string | null>(null)
  const [showUsePanel, setShowUsePanel] = useState(false)
  // Starts empty — each successful generation APPENDS its design(s) here so a
  // regenerate click adds a new card instead of replacing the previous one.
  // (MOCK_GENERATED_DESIGNS is only ever added via the mock branch below.)
  const [designs, setDesigns] = useState<GeneratedDesign[]>([])
  const [attemptsLeft, setAttemptsLeft] = useState(isLoggedIn ? FREE_ATTEMPTS_LIMIT : 0)
  const [generationError, setGenerationError] = useState<string | null>(null)
  /* Set only by the NO_GENERATIONS_LEFT branch, so the message above can tell the two apart without
     matching on the text of an error string. */
  const [outOfGenerations, setOutOfGenerations] = useState(false)
  // Bumped whenever "Use This Design" is clicked — PriceEstimator watches
  // this to auto-expand itself instead of requiring a second manual click.
  const [priceEstimatorOpenSignal, setPriceEstimatorOpenSignal] = useState(0)
  // The real Medusa product + the confirmed delivery pincode — both owned and set by PriceEstimator
  // (pincode gates its pricing, "Save This Cake" creates the product), and both needed by BakerFinder,
  // which no longer collects or creates either of these itself.
  const [savedProduct, setSavedProduct] = useState<SavedAiCakeProduct | null>(null)
  const [confirmedPincode, setConfirmedPincode] = useState<string | null>(null)
  // Whether the customer has actually reached the baker panel (BakerFinder reports this when it opens),
  // so the rail can show "Order" as current rather than parking on "Baker" forever.
  const [reachedOrder, setReachedOrder] = useState(false)

  /**
   * Where the customer is in the four-step flow, derived from real state rather than tracked
   * separately — there's no way for the rail to drift out of sync with what's actually on screen.
   *   design → nothing accepted yet
   *   price  → a design is selected, but no product created
   *   baker  → the price is locked (savedProduct exists), choosing who bakes it
   *   order  → a baker has been picked, heading for the cart
   */
  const currentStep: StudioStep = reachedOrder
    ? "order"
    : savedProduct
      ? "baker"
      : selectedDesignId
        ? "price"
        : "design"

  // Lightbox state
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [lightboxIndex, setLightboxIndex] = useState(0)

  const hasAttempts = attemptsLeft > 0
  const canGenerate =
    isLoggedIn &&
    hasAttempts &&
    (prompt.trim().length > 0 || Boolean(referenceUploadId)) &&
    !generating &&
    !referenceUploading
  const cfMessage = CF_OCCASION_MESSAGES[sel.occasion] ?? CF_OCCASION_MESSAGES["Special"]

  /**
   * Keeps what the customer already chose, unless the loaded options no longer contain it.
   *
   * This used to be `options?.[0]?.value ?? prev.value`, which unconditionally replaced weight,
   * style, occasion and flavour with the FIRST option the moment the config fetch resolved. The
   * fetch races the customer: choose 1 kg before it lands and the selection was silently reset to
   * 0.5 kg — the first weight in the list. Worse, the reset was invisible in the generator, so the
   * design was made at one weight and the price panel opened at another, and the customer only
   * noticed when correcting it changed the price.
   *
   * The `[0]` fallback still exists, but only for its real purpose: a value that came from the
   * hardcoded fallback list and genuinely is not offered by the live config.
   */
  const keepIfStillOffered = <T extends { value: string }>(
    current: string,
    options: T[] | undefined
  ): string => {
    if (!options?.length) return current
    return options.some((option) => option.value === current) ? current : options[0].value
  }

  /**
   * What this customer actually has left, from the server.
   *
   * Replaces the build-time number above with the only figure that matters: the same one the
   * generate route will enforce. Without it the badge counted down from whatever the JSON file said
   * and the refusal arrived as a surprise — and a refresh reset it, because the count lived in this
   * component.
   *
   * Silent on failure. The Studio works without a badge; it must not fail to load because a count
   * could not be read, and a missing badge cannot hand anybody an attempt they do not have since
   * the generate route checks again anyway.
   */
  useEffect(() => {
    if (!isLoggedIn) {
      setAttemptsLeft(0)
      return
    }
    let cancelled = false
    fetch("/api/ai-studio/allowance", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { remaining?: number | null } | null) => {
        if (cancelled || data?.remaining == null) return
        setAttemptsLeft(Math.max(0, data.remaining))
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isLoggedIn])


  // Load selectors + AI model options from config
  useEffect(() => {
    fetch("/api/ai-cake-studio-config")
      .then((r) => r.json())
      .then((data: {
        selectors?: StudioSelectors
        freeAttemptsLimit?: number
        aiImageModels?: { options?: AiModelOption[] }
      }) => {
        /**
         * A starting point only, and immediately corrected below.
         *
         * This number comes from a JSON file shipped with the build. It said 50 because somebody set
         * it to 50 for testing, and it was never the customer's real allowance — that is the
         * configured base plus whatever support has given them, minus what they have used, and only
         * the server knows it.
         */
        if (data.freeAttemptsLimit != null) {
          setAttemptsLeft(isLoggedIn ? data.freeAttemptsLimit : 0)
        }
        if (data.selectors) {
          setSelectors(data.selectors)
          setSel((prev) => ({
            ...prev,
            style: keepIfStillOffered(prev.style, data.selectors!.styles),
            occasion: keepIfStillOffered(prev.occasion, data.selectors!.occasions),
            flavor: keepIfStillOffered(prev.flavor, data.selectors!.flavors),
            weight: keepIfStillOffered(prev.weight, data.selectors!.weights),
          }))
        }
        const fetchedOptions = data.aiImageModels?.options
        if (fetchedOptions && fetchedOptions.length > 0) {
          setAiModelOptions(fetchedOptions)
          setAiModelId(pickDefaultModelId(fetchedOptions))
        }
      })
      .catch(() => {})
  }, [isLoggedIn])

  /**
   * Generated designs survive a reload.
   *
   * They used to live in React state only, so a refresh, a back button, or a phone call mid-flow wiped
   * them — and each one cost the customer a free attempt and cost us a real image generation. The
   * images themselves are already on S3; all that's needed is to remember which ones this browser
   * produced. Kept for a day, which comfortably covers "I'll finish this tonight" without hoarding.
   */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DESIGNS_STORAGE_KEY)
      if (!raw) return
      const saved = JSON.parse(raw) as { at: number; designs: GeneratedDesign[] }
      if (!saved?.designs?.length) return
      if (Date.now() - saved.at > DESIGNS_TTL_MS) {
        localStorage.removeItem(DESIGNS_STORAGE_KEY)
        return
      }
      setDesigns(saved.designs)
      setGenerated(true)
    } catch {
      // Corrupt or unavailable storage (private mode, quota) — carry on with an empty studio.
    }
  }, [])

  useEffect(() => {
    try {
      if (designs.length === 0) {
        localStorage.removeItem(DESIGNS_STORAGE_KEY)
        return
      }
      localStorage.setItem(
        DESIGNS_STORAGE_KEY,
        JSON.stringify({ at: Date.now(), designs })
      )
    } catch {
      // Storage full or blocked — the studio still works, it just won't remember.
    }
  }, [designs])

  /**
   * Re-evaluate which options are still possible whenever a selection changes. Debounced lightly —
   * this is a cheap read (the engine caches its rule set and catalogue) but there's no reason to fire
   * it on every pill tap in a rapid sequence.
   */
  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchAiCakeConstraints({
        weight: sel.weight,
        tiers: sel.tiers,
        shape: sel.shape,
        style: sel.style,
        flavor: sel.flavor,
      }).then((result) => {
        if (result) setConstraints(result)
      })
    }, 200)
    return () => clearTimeout(timer)
  }, [sel.weight, sel.tiers, sel.shape, sel.style, sel.flavor])

  /** attributeKey -> (value token -> validity), so each pill group can look up its own options. */
  const constraintsByAttribute = useMemo(() => {
    const byAttr = new Map<string, Map<string, OptionConstraint>>()
    for (const option of constraints?.options ?? []) {
      byAttr.set(
        option.attributeKey,
        new Map(
          option.values.map((v) => [
            v.value,
            { enabled: v.enabled, recommended: v.recommended, reason: v.reason },
          ])
        )
      )
    }
    return byAttr
  }, [constraints])

  const constraintViolations = constraints?.violations ?? []

  // Listen for "Use this prompt" / "Use this cake" from showcase gallery
  useEffect(() => {
    // Check if navigated from gallery page with a prompt
    const storedPrompt = sessionStorage.getItem("cf-use-prompt")
    if (storedPrompt) {
      try {
        applyUsePromptPayload(JSON.parse(storedPrompt))
      } catch {
        // Older/malformed payload (plain string, not JSON) — still usable as the prompt itself
        applyUsePromptPayload({ prompt: storedPrompt })
      }
      sessionStorage.removeItem("cf-use-prompt")
    }
    // Check if navigated from gallery page with a specific cake — skips the
    // prompt/generate step entirely, jumps straight to accepting that design.
    const storedCake = sessionStorage.getItem("cf-use-cake")
    if (storedCake) {
      try {
        adoptShowcaseDesign(JSON.parse(storedCake))
      } catch {
        // Malformed payload — ignore, nothing to recover
      }
      sessionStorage.removeItem("cf-use-cake")
    }
    // Listen for same-page events from the compact showcase section
    const promptHandler = (e: Event) => {
      const detail = (e as CustomEvent<UsePromptPayload>).detail
      if (detail?.prompt) {
        applyUsePromptPayload(detail)
      }
    }
    const cakeHandler = (e: Event) => {
      const detail = (e as CustomEvent<UseCakePayload>).detail
      if (detail?.imageUrl) {
        adoptShowcaseDesign(detail)
      }
    }
    window.addEventListener("use-showcase-prompt", promptHandler)
    window.addEventListener("use-showcase-cake", cakeHandler)
    return () => {
      window.removeEventListener("use-showcase-prompt", promptHandler)
      window.removeEventListener("use-showcase-cake", cakeHandler)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const doReferenceUpload = async (file: File, purpose: "theme_reference" | "recreate_cake" | "photo_cake") => {
    setReferenceUploadError(null)
    setReferenceUploadId(null)
    setReferenceUploading(true)
    const result = await uploadReferenceImage(file, purpose)
    setReferenceUploading(false)

    if (!result.success || !result.uploadId) {
      setReferenceUploadError(result.error || "Upload failed. Please try again.")
      return
    }
    setReferenceUploadId(result.uploadId)
  }

  const handleReferenceFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = "" // allow re-selecting the same file later
    if (!file) return

    if (referencePreviewUrl) URL.revokeObjectURL(referencePreviewUrl)
    setReferenceFile(file)
    setReferencePreviewUrl(URL.createObjectURL(file))

    // Checked client-side first so an oversized photo fails instantly with a
    // clear message, instead of round-tripping to the server (or a proxy in
    // front of it) just to get rejected there.
    if (file.size > MAX_UPLOAD_BYTES) {
      setReferenceUploadId(null)
      setReferenceUploadError(
        `That photo is ${(file.size / (1024 * 1024)).toFixed(1)}MB — please choose one under ${MAX_UPLOAD_MB}MB.`
      )
      return
    }

    void doReferenceUpload(file, referencePurpose)
  }

  const handleReferencePurposeChange = (purpose: "theme_reference" | "recreate_cake" | "photo_cake") => {
    setReferencePurpose(purpose)
    // Purpose is fixed on the upload itself — if a file's already picked,
    // re-upload under the new purpose rather than letting the two disagree.
    if (referenceFile) void doReferenceUpload(referenceFile, purpose)
  }

  const handleRemoveReference = () => {
    if (referencePreviewUrl) URL.revokeObjectURL(referencePreviewUrl)
    setReferenceFile(null)
    setReferencePreviewUrl(null)
    setReferenceUploadId(null)
    setReferenceUploadError(null)
  }

  const handleGenerate = async () => {
    if (!canGenerate) return

    /**
     * The intent half of the pair, fired here rather than on the hero button.
     *
     * The hero's event (`studio_hero_prompt_submitted`) is a scroll-to-studio, several steps earlier
     * — comparing that against completed designs would measure "did they scroll", not "did the AI
     * deliver". This is the click that actually asks for a generation, so this is what
     * `studio_design_generated` should be read against.
     */
    const startedAt = Date.now()
    track("studio_generate_clicked", {
      prompt_length: prompt.trim().length,
      style: sel.style,
      occasion: sel.occasion,
      has_reference_image: Boolean(referenceUploadId),
      attempts_left: attemptsLeft,
    })

    setGenerating(true)
    setGenerationError(null)
    setOutOfGenerations(false)
    setSelectedDesignId(null)
    setShowUsePanel(false)
    setHoroscopeQuote(null)

    if (USE_MOCK_AI_STUDIO) {
      await new Promise((resolve) => setTimeout(resolve, 1800))
      // Append (with freshly-suffixed ids so React keys stay unique across
      // repeated mock "generations") instead of replacing — same behavior
      // as the real branch below.
      setDesigns((prev) => [
        ...prev,
        ...MOCK_GENERATED_DESIGNS.map((d) => ({
          ...d,
          id: `${d.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        })),
      ])
      setGenerating(false)
      setGenerated(true)
      setAttemptsLeft((prev) => Math.max(0, prev - 1))
      return
    }

    const selectedModel = aiModelOptions.find((o) => o.id === aiModelId)

    const result = await generateCakeDesigns({
      prompt,
      style: sel.style,
      occasion: sel.occasion,
      flavor: sel.flavor,
      // weight belongs here with tiers and shape — it is part of what the image depicts, not a
      // later checkout choice. It was the one field of the three left out, so every design ever
      // generated stored NULL for it. That NULL is why adopting a community cake did not carry its
      // size over: the showcase response drops the key, the adopt handler sees nothing to apply,
      // and the customer's own current weight silently priced someone else's cake.
      weight: sel.weight,
      tiers: sel.tiers,
      shape: sel.shape,
      color: sel.color,
      cakeMessage: sel.cakeMessage.trim() || undefined,
      zodiacInfluence: { sign: effectiveZodiac.sign, suggestion: effectiveZodiac.suggestion },
      age: age ?? undefined,
      imageProvider: selectedModel?.provider,
      imageModel: selectedModel?.model,
      referenceUploadId: referenceUploadId ?? undefined,
      shareToGallery,
    })

    setGenerating(false)

    if (!result.success || !result.designs?.length) {
      /**
       * The failure counter is what explains the gap between clicks and designs.
       *
       * Without it, `studio_generate_clicked` minus `studio_design_generated` is an unexplained
       * drop that looks like people changing their minds — when it may be the image provider timing
       * out. The error text comes from our own action, not from user input, so it is safe to send.
       */
      track("studio_generation_failed", {
        duration_ms: Date.now() - startedAt,
        reason: result.error || "unknown",
        model: selectedModel?.model,
      })
      /**
       * Out of generations is not a failure — it is the limit working.
       *
       * Worth its own branch because the wording decides what the customer does next. A generic
       * "something went wrong" invites a refresh, which used to reset the counter and did nothing
       * now that it is counted server-side; telling them to talk to us is the whole point of the
       * allowance being toppable up by hand.
       */
      if (result.code === "NO_GENERATIONS_LEFT") {
        setAttemptsLeft(0)
        setOutOfGenerations(true)
        setGenerationError(
          result.error ||
            "You have used all your design generations. Talk to us and we can add more to your account."
        )
        return
      }

      /* The image service itself failed. "Try again" alone kept people retrying a model that had
         been switched off for weeks; name the other model they can pick instead, when there is one. */
      if (result.code === "PROVIDER_ERROR") {
        const other = aiModelOptions.find((o) => o.enabled && o.id !== aiModelId)
        setGenerationError(
          other
            ? `${selectedModel?.label ?? "This design model"} isn't responding right now. Choose ${other.label} under “AI model” and try again — your description is kept.`
            : "Our design service isn't responding right now. Please try again in a few minutes — your description is kept."
        )
        return
      }

      setGenerationError(result.error || "Something went wrong. Please try again.")
      return
    }

    /**
     * The completion half of the pair.
     *
     * Deliberately not fired in the USE_MOCK_AI_STUDIO branch above: mock designs are canned data
     * that never touched an image provider, and reporting them would make generation look faster
     * and far more reliable than it is in any environment where the mock is switched on.
     *
     * duration_ms is the number to watch — "how long will people wait" is answerable from it, and
     * it is the one thing the funnel counts alone cannot tell you.
     */
    track("studio_design_generated", {
      duration_ms: Date.now() - startedAt,
      design_count: result.designs.length,
      style: sel.style,
      occasion: sel.occasion,
      flavor: sel.flavor,
      tiers: sel.tiers,
      shape: sel.shape,
      has_reference_image: Boolean(referenceUploadId),
      model: selectedModel?.model,
      provider: selectedModel?.provider,
    })

    // Append new design(s) to whatever's already there — a regenerate click
    // adds another card instead of replacing the previous one.
    setDesigns((prev) => [
      ...prev,
      ...result.designs!.map((d) => ({
        id: d.id,
        designId: d.id,
        title: d.title,
        description: d.description,
        style: d.style,
        gradient: "from-cf-purple-400 via-purple-300 to-indigo-400",
        liked: false,
        imageUrl: d.imageUrl,
        compiledPrompt: d.compiledPrompt,
        isPublic: d.isPublic === true,
      })),
    ])
    setGenerated(true)
    setHoroscopeQuote(result.horoscopeQuote || null)
    /**
     * The server's count wins over anything this page was holding.
     *
     * `generationsRemaining` is read back from the generations table after the design is written, so
     * it already accounts for whether a failed attempt consumes an allowance — a decision an
     * operator makes in OPS and this component must not second-guess. The two fallbacks behind it
     * are for a backend that has not shipped this yet.
     */
    setAttemptsLeft((prev) => {
      if (result.generationsRemaining != null && result.generationsRemaining >= 0) {
        return result.generationsRemaining
      }
      if (result.creditsRemaining != null && result.creditsRemaining >= 0) {
        return result.creditsRemaining
      }
      return Math.max(0, prev - 1)
    })
  }

  const handleSelectDesign = (id: string) => {
    setSelectedDesignId(id)
    setShowUsePanel(true)
    // Selecting a design is what reveals the Share button, so this is the last moment before it can
    // be tapped — and on iOS the file has to already be in hand by then. See prefetchShareFile.
    const design = designs.find((d) => d.id === id)
    if (design) void prefetchShareFile(design)
  }

  /**
   * Positive, one-click "accept this one" action — locks in the design and
   * jumps straight to the price estimate instead of using the prompt again.
   * Only attributes the price estimator itself exposes (weight, flavor,
   * message, delivery, add-ons) remain editable from here on; the visual
   * design itself is now fixed to this generated image.
   */
  const handleAcceptDesign = (id: string) => {
    setSelectedDesignId(id)
    setShowUsePanel(true)
    setPriceEstimatorOpenSignal((n) => n + 1)
    requestAnimationFrame(() => {
      document.querySelector("[data-price-estimator]")?.scrollIntoView({ behavior: "smooth", block: "start" })
    })
  }

  /**
   * "Use this cake" — adopts an already-generated design (from the showcase gallery, same-page or
   * cross-page) as a card here and immediately accepts it, so the customer never has to type a prompt
   * for this cake at all.
   *
   * Adopting the design is unconditional — that's the whole point of the button. What *is* asked about
   * is the design's style/occasion/flavor: if the customer has already picked their own, those get
   * overwritten, and this used to happen with no indication at all. Same inline choice the template
   * chips use. Untouched defaults are overwritten silently, since there's nothing there to lose.
   */
  const adoptShowcaseDesign = (payload: UseCakePayload) => {
    const adopted: GeneratedDesign = {
      id: `showcase-${payload.id}`,
      designId: payload.id,
      title: `${payload.style}${payload.occasion ? " · " + payload.occasion : ""} Cake`,
      description: payload.prompt,
      gradient: "from-cf-purple-400 via-purple-300 to-indigo-400",
      style: payload.style,
      liked: false,
      imageUrl: payload.imageUrl,
      compiledPrompt: payload.compiledPrompt,
      isPublic: true,
    }

    /**
     * The physical spec is applied unconditionally, unlike style/occasion/flavor below.
     *
     * Those are taste — the customer may well want this design in their own flavour. Weight, tiers and
     * shape are what the image *is*: adopting a photo of a 3-tier cake and quoting it as a 0.5 kg
     * single tier is simply the wrong price for the thing on screen, and that mismatch followed
     * through to the cart. There's no version of "keep mine" that makes the picture correct.
     */
    if (payload.weight || payload.tiers || payload.shape) {
      setSel((c) => ({
        ...c,
        weight: payload.weight || c.weight,
        tiers: payload.tiers || c.tiers,
        shape: payload.shape || c.shape,
      }))
    }

    const carriesSettings = Boolean(payload.style || payload.occasion || payload.flavor)
    if (carriesSettings && settingsTouched) {
      setPendingCakeSettings({
        style: payload.style,
        occasion: payload.occasion,
        flavor: payload.flavor,
      })
    } else if (carriesSettings) {
      setSel((c) => ({
        ...c,
        style: payload.style || c.style,
        occasion: payload.occasion || c.occasion,
        flavor: payload.flavor || c.flavor,
      }))
    }

    setDesigns((prev) => [...prev, adopted])

    /**
     * Land on the design, not on the price estimator.
     *
     * This used to call handleAcceptDesign, which scrolls to `[data-price-estimator]` — correct when
     * somebody has just pressed "Use This Design" and asked for a price, wrong here. Arriving from
     * the gallery, the customer has not asked for anything yet: they tapped a cake they liked. The
     * estimator is *below* the card, so they landed past their own cake with the pincode field in
     * front of them and no visible sign of what else they could do.
     *
     * "Share this design" is the casualty. It sits in the panel beside the card, above where they
     * were dropped, and nothing on screen suggests scrolling back up — so the feature is invisible to
     * exactly the person most likely to use it, someone who just found a cake they liked enough to
     * click.
     *
     * The estimator still opens, so it is ready and waiting one scroll down.
     */
    setSelectedDesignId(adopted.id)
    setShowUsePanel(true)
    setPriceEstimatorOpenSignal((n) => n + 1)
    void prefetchShareFile(adopted)

    // The card does not exist until React has painted the new designs array.
    setTimeout(() => {
      document
        .getElementById(`design-card-${adopted.id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "start" })
    }, 250)
  }

  const applyPendingCakeSettings = () => {
    if (!pendingCakeSettings) return
    setSel((c) => ({
      ...c,
      style: pendingCakeSettings.style || c.style,
      occasion: pendingCakeSettings.occasion || c.occasion,
      flavor: pendingCakeSettings.flavor || c.flavor,
    }))
    setPendingCakeSettings(null)
  }

  /**
   * Template chips fill the prompt box. They used to overwrite unconditionally, so one stray click on
   * what looks like a harmless suggestion destroyed a description the customer may have spent real
   * thought on — no warning, no undo.
   *
   * Now the click asks first, the same way "Use this prompt" asks before loading a design's
   * style/occasion/flavor over the customer's own choices. Asking rather than refusing matters:
   * someone who genuinely wants to start over from a template shouldn't have to manually empty the
   * box to be allowed to. The choice is offered inline rather than through window.confirm so it can
   * be styled, isn't modal, and doesn't stop the page.
   */
  const handleTemplateClick = (templatePrompt: string) => {
    if (prompt.trim().length > 0) {
      setPendingTemplate(templatePrompt)
      return
    }
    setPrompt(templatePrompt)
  }

  const confirmTemplateReplace = () => {
    if (pendingTemplate) setPrompt(pendingTemplate)
    setPendingTemplate(null)
  }

  /**
   * "Use this prompt" — always loads the prompt text; if the design also
   * carried known style/occasion/flavor, asks before overwriting whatever
   * the customer may have already picked in the form, rather than silently
   * clobbering it (unlike "Use this cake," which replaces the whole design
   * outright, this flow is meant to be a starting point the customer keeps
   * customizing from).
   */
  const applyUsePromptPayload = (payload: UsePromptPayload) => {
    setPrompt(payload.prompt)
    const hasSettings = Boolean(payload.style || payload.occasion || payload.flavor)
    if (!hasSettings) return

    const wantsSettings =
      typeof window !== "undefined" &&
      window.confirm("Also load this design's style, occasion and flavor settings?")
    if (wantsSettings) {
      setSel((c) => ({
        ...c,
        style: payload.style || c.style,
        occasion: payload.occasion || c.occasion,
        flavor: payload.flavor || c.flavor,
      }))
    }
  }

  const handleExpandDesign = (index: number, e: React.MouseEvent) => {
    e.stopPropagation()
    setLightboxIndex(index)
    setLightboxOpen(true)
  }

  // Share logic
  const [showShareSheet, setShowShareSheet] = useState(false)
  const [sharing, setSharing] = useState(false)

  /**
   * "Share in the public gallery", chosen before generating (22 Dec 2026). Off until the customer
   * ticks it: designs are private unless they say otherwise. Once ticked, the choice is remembered
   * in this browser so a returning customer doesn't have to tick it every time; unticking forgets it.
   */
  const [shareToGallery, setShareToGallery] = useState(false)
  useEffect(() => {
    try {
      if (window.localStorage.getItem(SHARE_PREF_KEY) === "yes") setShareToGallery(true)
    } catch {}
  }, [])
  const handleShareChoice = (next: boolean) => {
    setShareToGallery(next)
    try {
      if (next) window.localStorage.setItem(SHARE_PREF_KEY, "yes")
      else window.localStorage.removeItem(SHARE_PREF_KEY)
    } catch {}
  }

  /**
   * Visibility changes the customer made after generating, by server-side id. A design with no
   * entry is as it was saved (design.isPublic).
   */
  const [visibilityOverrides, setVisibilityOverrides] = useState<Record<string, boolean>>({})

  const handleVisibilityChange = (designId: string, isPublic: boolean) => {
    setVisibilityOverrides((current) => ({ ...current, [designId]: isPublic }))
  }

  /**
   * What a given design should be shared as.
   *
   * `designPageUrl` returns null for a design with no server id or one the customer has made
   * private, and in both cases the Studio is the honest destination — it is a real page about the
   * thing being shared, where a 404 or a leaked private prompt is not.
   */
  const shareTargetFor = (design: GeneratedDesign) => {
    const origin = typeof window !== "undefined" ? window.location.origin : ""
    const shareable: ShareableDesign = {
      designId: design.designId,
      title: design.title,
      // The card's description is the prompt for designs adopted from the showcase, and the
      // design's own descriptive line otherwise. Either spells a better URL than the title, and the
      // gallery page resolves on the trailing id regardless of the prose.
      prompt: design.description,
      imageUrl: design.imageUrl,
      isPublic: design.designId
        ? visibilityOverrides[design.designId] ?? design.isPublic === true
        : false,
    }

    const designUrl = designPageUrl(shareable, origin)
    return {
      shareable,
      url: designUrl ?? `${origin}/ai-cake-studio`,
      /** True when the link lands on this design rather than on the generator. */
      isDesignUrl: Boolean(designUrl),
    }
  }

  /**
   * The design image, as a File, fetched ahead of the tap that shares it.
   *
   * Keyed by image URL and held in a ref rather than state: nothing renders from it, and a re-render
   * on every prefetch would be pure cost. Failures are cached as null so a broken image is not
   * re-fetched on every open — the share still works, just without the picture attached.
   */
  const shareFilesRef = useRef<Map<string, File | null>>(new Map())

  const prefetchShareFile = async (design: GeneratedDesign) => {
    const key = design.imageUrl
    if (!key || shareFilesRef.current.has(key)) return
    const file = await fetchDesignImageFile({ title: design.title, imageUrl: key })
    shareFilesRef.current.set(key, file)
  }

  const handleShare = async (design: GeneratedDesign) => {
    if (sharing) return
    const { shareable, url } = shareTargetFor(design)

    /**
     * Deliberately synchronous when the file is already cached.
     *
     * `has()` distinguishes "prefetched and failed" (null — share without a picture) from "never
     * prefetched" (undefined — let shareDesign fetch it). Only the second awaits, and only on
     * platforms that tolerate it.
     */
    const cached = design.imageUrl ? shareFilesRef.current.get(design.imageUrl) : undefined
    const hasCached = Boolean(design.imageUrl && shareFilesRef.current.has(design.imageUrl))

    setSharing(true)
    try {
      const outcome = await shareDesign(
        shareable,
        {
          text: designShareText(shareable, { occasion: sel.occasion, style: sel.style }),
          url,
        },
        hasCached ? cached ?? null : undefined
      )

      // Cancelled means the customer saw the sheet and dismissed it. Opening our own sheet on top of
      // that would be reopening something they just closed.
      if (outcome === "shared" || outcome === "cancelled") return
      setShowShareSheet(true)
    } finally {
      setSharing(false)
    }
  }

  /**
   * The fallback path, for browsers with no native share sheet — desktop, mostly.
   *
   * Saving the picture matters as much here as it does on a phone: a desktop customer showing a
   * design to a baker still needs the file, and "right-click, save image as" on a Next-optimised
   * `<img>` yields a webp at whatever size the layout asked for.
   */
  const handleDownloadImage = (design: GeneratedDesign) => {
    if (!design.imageUrl) return
    const link = document.createElement("a")
    link.href = designImageProxyUrl(design.imageUrl)
    link.download = designFileName({ title: design.title })
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  return (
    <section id="ai-studio" className="px-4 py-8 sm:px-6 lg:px-12">
      <div className="mx-auto max-w-7xl">
        <div className="overflow-hidden rounded-[26px] border border-cf-purple-100 bg-white p-5 shadow-[0_24px_60px_rgba(109,40,217,0.12)] sm:p-6">

          {/* Header */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            {/* h2, not h3. The page goes h1 (hero) then straight to this, and everything after it — how it
                works, the FAQ, the closing CTA — is an h2. The studio was sitting a level below
                sections that matter less, which is wrong for a screen reader walking the outline and
                wrong as a signal about what this page is for. Size is set by classes, so nothing
                moves visually. */}
            <h2 className="font-heading text-2xl font-bold text-slate-900 sm:text-3xl lg:text-4xl">Create Your Cake with AI</h2>
            {/* Was "Describe, choose style and let AI do the magic" — a third restatement of the hero's
                subtitle, sitting directly under it. Replaced with the one fact a person actually
                wants before starting: what it costs them to try. */}
            <p className="text-xs text-slate-500">Free to try · about a minute</p>
          </div>

          {/* Where the customer is in the real four-step journey. See StudioProgressRail for why the
              numbering moved here off the form's field groups. */}
          <StudioProgressRail current={currentStep} />

          {/* An adopted showcase cake carries its own style/occasion/flavor. The design itself is
              already applied; this only asks about replacing selections the customer made themselves. */}
          {pendingCakeSettings && (
            <div
              role="alertdialog"
              aria-label="Use this cake's settings?"
              className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3"
            >
              <p className="text-xs font-bold text-amber-800">Also use this cake&apos;s settings?</p>
              <p className="mt-0.5 text-[11px] leading-snug text-amber-700">
                It was made with{" "}
                <span className="font-semibold">
                  {[pendingCakeSettings.style, pendingCakeSettings.occasion, pendingCakeSettings.flavor]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                . Using them replaces the choices you&apos;ve already made.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={applyPendingCakeSettings}
                  className="rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-amber-700"
                >
                  Use theirs
                </button>
                <button
                  type="button"
                  onClick={() => setPendingCakeSettings(null)}
                  className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-[11px] font-bold text-amber-800 transition hover:bg-amber-100"
                >
                  Keep mine
                </button>
              </div>
            </div>
          )}

          {/* ── The composer ──────────────────────────────────────────────────────────────────
              This is the only thing on the page a customer must use, and it used to be the
              quietest element on it: a 1px border in cf-purple-100 over a 30%-opacity tint, while
              the template chips below carried a darker border and coloured text. The input read as
              disabled and the suggestions read as the primary control, so people looked past the
              box they were meant to type in.

              Rebuilt as a single composer surface, the shape everybody already knows from every
              messaging app they use: one bordered card that owns the text, the attachment and the
              model choice, and lights up as a whole when focused. The attachment moved in here from
              a separate dashed panel further down the page — a paperclip in a composer needs no
              heading to explain it, and the panel below now only appears once a photo exists. */}
          <label
            htmlFor="cake-prompt"
            className="mb-2 block text-sm font-semibold text-slate-700"
          >
            Describe your cake idea
          </label>

          <div className="rounded-2xl border-2 border-cf-purple-200 bg-white shadow-[0_2px_10px_rgba(123,47,247,0.06)] transition focus-within:border-cf-purple-500 focus-within:shadow-[0_4px_18px_rgba(123,47,247,0.14)]">
            <textarea
              id="cake-prompt"
              value={prompt}
              onChange={(e) => {
                setPrompt(e.target.value.slice(0, 320))
                // Editing the description answers the question implicitly — withdraw the offer.
                if (pendingTemplate) setPendingTemplate(null)
              }}
              rows={3}
              disabled={generating}
              placeholder="A two tier princess cake with pink roses and a golden crown…"
              className="w-full resize-none rounded-t-2xl border-0 bg-transparent p-4 text-[15px] leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-0 disabled:cursor-not-allowed disabled:opacity-60"
            />

            {/* The composer's own toolbar. Everything that acts on the prompt lives on this row. */}
            <div className="flex items-center gap-2 border-t border-cf-purple-100 px-2.5 py-2">
              <label
                title="Add a reference photo"
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[12px] font-semibold text-cf-purple-700 transition hover:bg-cf-purple-50 ${
                  generating ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                }`}
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M18.375 12.739l-7.693 7.693a4.5 4.5 0 01-6.364-6.364l10.94-10.94A3 3 0 1119.5 7.372L8.552 18.32m.009-.01l-.01.01m5.699-9.941l-7.81 7.81a1.5 1.5 0 002.112 2.13" />
                </svg>
                <span>Photo</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={handleReferenceFileSelect}
                  disabled={generating}
                />
              </label>

              <div
                role="radiogroup"
                aria-label="AI model"
                className="flex items-center gap-1 rounded-full bg-cf-purple-50 p-0.5"
              >
                {aiModelOptions.filter((opt) => opt.enabled).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={aiModelId === opt.id}
                    title={opt.hint}
                    disabled={generating}
                    onClick={() => setAiModelId(opt.id)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                      aiModelId === opt.id
                        ? "bg-cf-purple-600 text-white shadow-sm"
                        : "text-cf-purple-500 hover:bg-cf-purple-100"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Only once it starts to matter. A counter sitting at 0/320 beside an empty box reads
                  as a limit to worry about rather than a help. */}
              <span
                className={`ml-auto shrink-0 pr-1 text-[11px] tabular-nums ${
                  prompt.length > 280 ? "font-semibold text-amber-600" : "text-slate-400"
                }`}
              >
                {prompt.length > 200 ? `${prompt.length}/320` : ""}
              </span>
            </div>
          </div>

          {/* Prompt templates — see handleTemplateClick for why these don't overwrite blindly.
              Anchored because the page's closing CTA offers to show them, and its link previously
              pointed at a section that is not rendered on this page at all. */}
          <div id="prompt-templates" className="mt-3">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-xs font-semibold text-slate-500">
                {prompt.trim() ? "Or start from a template:" : "Not sure what to type? Pick a template:"}
              </p>
            </div>

            {/* Asked, not assumed — a template click with text already in the box offers the swap
                rather than performing it. Nothing changes until one of these two buttons is pressed. */}
            {pendingTemplate && (
              <div
                role="alertdialog"
                aria-label="Replace your description?"
                className="mb-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5"
              >
                <p className="text-[11px] font-bold text-amber-800">
                  Replace what you&apos;ve written?
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-amber-700">
                  This template will overwrite your current description.
                </p>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={confirmTemplateReplace}
                    className="rounded-lg bg-amber-600 px-3 py-1 text-[11px] font-bold text-white transition hover:bg-amber-700"
                  >
                    Replace it
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingTemplate(null)}
                    className="rounded-lg border border-amber-300 bg-white px-3 py-1 text-[11px] font-bold text-amber-800 transition hover:bg-amber-100"
                  >
                    Keep mine
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {PROMPT_TEMPLATES.map((t) => (
                <button
                  key={t.label}
                  type="button"
                  disabled={generating}
                  onClick={() => handleTemplateClick(t.prompt)}
                  className="rounded-full border border-cf-purple-200 bg-cf-purple-50 px-3 py-1 text-xs font-medium text-cf-purple-700 transition hover:border-cf-purple-400 hover:bg-cf-purple-100 disabled:opacity-50"
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Reference image — the attached state only.

              The "+ Add a photo" empty state that used to live here is gone: it was a dashed panel
              with its own heading, sitting below the templates, competing with the thing it belongs
              to. Adding a photo is now the paperclip inside the composer. What remains here is what
              a paperclip cannot express — the preview, and the choice between "inspire me with this"
              and "recreate this cake", which changes what the model is asked to do. */}
          {referenceFile && (
          <div className="mt-4 rounded-2xl border border-cf-purple-200 bg-cf-purple-50/40 p-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">
              📷 Your reference photo
            </p>
            {referenceFile && (
              <div className="flex items-start gap-3">
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-cf-purple-200 bg-white">
                  {referencePreviewUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={referencePreviewUrl} alt="Reference" className="h-full w-full object-cover" />
                  )}
                  {referenceUploading && (
                    <div className="absolute inset-0 flex items-center justify-center bg-white/70">
                      <svg className="h-5 w-5 animate-spin text-cf-purple-500" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 11-8 8z" />
                      </svg>
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={referenceUploading}
                      onClick={() => handleReferencePurposeChange("theme_reference")}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-60 ${
                        referencePurpose === "theme_reference"
                          ? "bg-cf-purple-600 text-white"
                          : "border border-cf-purple-200 bg-white text-cf-purple-700"
                      }`}
                    >
                      Theme inspiration
                    </button>
                    <button
                      type="button"
                      disabled={referenceUploading}
                      onClick={() => handleReferencePurposeChange("recreate_cake")}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-60 ${
                        referencePurpose === "recreate_cake"
                          ? "bg-cf-purple-600 text-white"
                          : "border border-cf-purple-200 bg-white text-cf-purple-700"
                      }`}
                    >
                      Recreate this cake
                    </button>
                    <button
                      type="button"
                      disabled={referenceUploading}
                      onClick={() => handleReferencePurposeChange("photo_cake")}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-60 ${
                        referencePurpose === "photo_cake"
                          ? "bg-cf-purple-600 text-white"
                          : "border border-cf-purple-200 bg-white text-cf-purple-700"
                      }`}
                    >
                      Photo cake
                    </button>
                  </div>

                  {referencePurpose === "photo_cake" && (
                    <p className="mt-1.5 text-[11px] italic text-slate-500">
                      AI will create a cake design featuring this photo&apos;s subject — a stylized artistic
                      depiction, not a literal photo print.
                    </p>
                  )}

                  {referenceUploading && (
                    <p className="mt-1.5 text-[11px] text-slate-500">Uploading...</p>
                  )}
                  {!referenceUploading && referenceUploadId && (
                    <p className="mt-1.5 text-[11px] font-semibold text-emerald-600">
                      ✓ Ready — we&apos;ll use this alongside your description.
                    </p>
                  )}
                  {!referenceUploading && referenceUploadError && (
                    <p className="mt-1.5 text-[11px] font-semibold text-red-600">{referenceUploadError}</p>
                  )}

                  <button
                    type="button"
                    onClick={handleRemoveReference}
                    className="mt-1.5 text-[11px] font-semibold text-slate-400 transition hover:text-red-500"
                  >
                    Remove
                  </button>
                </div>
              </div>
            )}
          </div>
          )}

          {/* ── Primary — the fields that decide size/shape/price, always visible ── */}
          <div className="mt-5 space-y-4 rounded-2xl border-2 border-cf-purple-200 bg-white p-4 shadow-sm">
            {/* No number here — these field groups aren't the steps. The real sequence is in the
                progress rail at the top of the panel. */}
            <div className="flex items-center gap-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-cf-purple-700">Core details</p>
            </div>

            {/* A combination that breaks a rule, caught here rather than at the price step. The pills
                below already close off what isn't possible; this explains a selection that became
                invalid because something else changed around it. */}
            {constraintViolations.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5" role="status">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
                  Not possible to bake
                </p>
                <ul className="mt-1 space-y-0.5">
                  {constraintViolations.map((v) => (
                    <li key={v.attributeKey} className="text-xs text-amber-900">{v.message}</li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Weight</p>
              <PillSelector
                options={selectors.weights || FALLBACK_SELECTORS.weights!}
                constraints={constraintsByAttribute.get("weight")}
                value={sel.weight}
                onChange={(v) => setSel((c) => ({ ...c, weight: v }))}
                disabled={generating}
              />
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Tiers</p>
              <PillSelector
                options={selectors.tiers || FALLBACK_SELECTORS.tiers!}
                constraints={constraintsByAttribute.get("tiers")}
                value={sel.tiers}
                onChange={(v) => {
                  setSel((c) => {
                    // Weight and Tiers are independent pills, so raising Tiers without touching
                    // Weight used to leave Weight at whatever it already was (often the 1kg default)
                    // — an invalid combination the constraint engine correctly rejects, since a
                    // multi-tier cake needs more cake than that to actually stack. Bump Weight up to
                    // this tier count's sensible default, but only ever up: a customer who deliberately
                    // picked a larger weight for fewer tiers keeps that choice.
                    const suggested = TIER_DEFAULT_WEIGHT[v]
                    const weight =
                      suggested && parseFloat(suggested) > parseFloat(c.weight)
                        ? suggested
                        : c.weight
                    return { ...c, tiers: v, weight }
                  })
                }}
                disabled={generating}
              />
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Shape</p>
              <PillSelector
                options={SHAPE_OPTIONS}
                constraints={constraintsByAttribute.get("shape")}
                value={sel.shape}
                onChange={(v) => setSel((c) => ({ ...c, shape: v }))}
                disabled={generating}
              />
            </div>

            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Message on cake (optional)</p>
              <input
                type="text"
                placeholder="e.g. Happy Birthday Priya"
                value={sel.cakeMessage}
                onChange={(e) => setSel((c) => ({ ...c, cakeMessage: e.target.value.slice(0, 50) }))}
                disabled={generating}
                className="w-full rounded-xl border border-cf-purple-200 bg-cf-purple-50/30 px-3 py-2 text-sm text-slate-700 placeholder:text-slate-400 focus:border-cf-purple-400 focus:outline-none disabled:opacity-60"
              />
              <p className="mt-1 text-right text-[10px] text-slate-400">{sel.cakeMessage.length}/50</p>
              <p className="mt-1 text-[10px] italic text-slate-400">
                We&apos;ll try to show this on the AI preview — and you can add or change it again once you pick a design, in the price estimate section.
              </p>
            </div>
          </div>

          {/* ── Secondary — collapsed by default, the fields most people leave at their default ── */}
          <div className="mt-4 overflow-hidden rounded-2xl border-l-4 border-indigo-300 bg-indigo-50/50">
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
            >
              <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-indigo-700">
                Style, occasion, flavor &amp; color
              </span>
              <motion.span animate={{ rotate: showMore ? 180 : 0 }} transition={{ duration: 0.2 }} className="text-indigo-400">
                ▼
              </motion.span>
            </button>
            <AnimatePresence initial={false}>
              {showMore && (
                <motion.div
                  key="more"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="space-y-4 px-4 pb-4">
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Style</p>
                      <PillSelector
                        options={selectors.styles}
                        value={sel.style}
                        onChange={(v) => { setSettingsTouched(true); setSel((c) => ({ ...c, style: v })) }}
                        disabled={generating}
                      />
                    </div>
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Occasion</p>
                      <PillSelector
                        options={selectors.occasions}
                        value={sel.occasion}
                        onChange={(v) => { setSettingsTouched(true); setSel((c) => ({ ...c, occasion: v })) }}
                        disabled={generating}
                      />
                    </div>
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Flavor</p>
                      <PillSelector
                        options={selectors.flavors}
                        value={sel.flavor}
                        onChange={(v) => { setSettingsTouched(true); setSel((c) => ({ ...c, flavor: v })) }}
                        disabled={generating}
                      />
                    </div>
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.15em] text-slate-500">Color preference</p>
                      <PillSelector
                        options={COLOR_OPTIONS}
                        value={sel.color}
                        onChange={(v) => setSel((c) => ({ ...c, color: v }))}
                        disabled={generating}
                        size="small"
                      />
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* ── Tertiary — collapsed by default, the fun-but-optional extra ── */}
          <div className="mt-4 overflow-hidden rounded-2xl border-l-4 border-fuchsia-300 bg-fuchsia-50/50">
            <button
              type="button"
              onClick={() => setShowExtras((v) => !v)}
              className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left"
            >
              <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-fuchsia-700">
                🔮 Horoscope influence (optional)
              </span>
              <motion.span animate={{ rotate: showExtras ? 180 : 0 }} transition={{ duration: 0.2 }} className="text-fuchsia-400">
                ▼
              </motion.span>
            </button>
            <AnimatePresence initial={false}>
              {showExtras && (
                <motion.div
                  key="extras"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <div>
                        <p className="mb-1 text-[11px] text-slate-400">Date of birth (optional)</p>
                        <input
                          type="date"
                          value={dob}
                          onChange={(e) => setDob(e.target.value)}
                          max={todayStr}
                          disabled={generating}
                          className="rounded-xl border border-fuchsia-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-fuchsia-400 focus:outline-none disabled:opacity-60"
                        />
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-sm font-bold text-fuchsia-700 ring-1 ring-fuchsia-200">
                        {effectiveZodiac.emoji} {effectiveZodiac.sign}
                      </span>
                    </div>
                    <p className="mt-2 rounded-xl bg-fuchsia-100/60 px-3 py-2 text-xs italic text-fuchsia-700">
                      ✨ {dob
                        ? `We'll blend in a touch of ${effectiveZodiac.sign} energy, based on your birthday.`
                        : `We'll blend in this season's ${effectiveZodiac.sign} energy — add your birthday above to use your own sign instead.`}
                    </p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* CTA area */}
          <div className="mt-4">
            {!isLoggedIn && (
              <MobileOtpAuth
                attemptsLimit={FREE_ATTEMPTS_LIMIT}
                title="Sign in to generate your cake"
              />
            )}

            {isLoggedIn && !hasAttempts && (
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" disabled className="cursor-not-allowed rounded-xl bg-slate-200 px-5 py-3 text-sm font-bold text-slate-500">
                  No free attempts left
                </button>
                <ExhaustedBanner />
              </div>
            )}

            {isLoggedIn && hasAttempts && (
              <div className="flex flex-wrap items-center gap-3">
                <motion.button
                  type="button"
                  onClick={handleGenerate}
                  disabled={!canGenerate}
                  whileTap={canGenerate ? { scale: 0.98 } : {}}
                  className={`rounded-xl px-5 py-3 text-sm font-bold text-white transition ${
                    canGenerate
                      ? "bg-gradient-to-r from-cf-purple-600 to-purple-600 shadow-md shadow-cf-purple-200 hover:from-cf-purple-700 hover:to-purple-700"
                      : "cursor-not-allowed bg-slate-300"
                  }`}
                >
                  {generating ? (
                    <span className="flex items-center gap-2">
                      <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 11-8 8z" />
                      </svg>
                      Generating...
                    </span>
                  ) : (
                    "✨ Generate Cake Ideas"
                  )}
                </motion.button>

                <AttemptsBadge attemptsLeft={attemptsLeft} />
              </div>
            )}

            {isLoggedIn && hasAttempts && (
              <label className="flex max-w-xl cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left">
                <input
                  type="checkbox"
                  checked={shareToGallery}
                  onChange={(e) => handleShareChoice(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-cf-purple-600"
                />
                <span className="text-xs leading-relaxed text-slate-600">
                  <span className="font-semibold text-slate-800">Share these designs in the public gallery</span>
                  <br />
                  {GALLERY_DISCLOSURE} Leave this unticked to keep them private.
                </span>
              </label>
            )}

            {/**
              * Running out is not a failure, so it does not get the failure treatment.
              *
              * The red "Generation failed" box is right for a provider error and wrong here: the
              * customer did nothing wrong and nothing broke. What they need is the way forward,
              * which is why the refine panel below IS the message rather than sitting under it.
              */}
            {generationError && outOfGenerations && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-3"
              >
                <p className="mb-2 text-sm text-slate-600">{generationError}</p>
                <RefineRequest isLoggedIn={isLoggedIn} prominent />
              </motion.div>
            )}

            {generationError && !outOfGenerations && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3"
              >
                <p className="text-sm font-semibold text-red-700">Generation failed</p>
                <p className="mt-1 text-xs text-red-600">{generationError}</p>
              </motion.div>
            )}
          </div>
        </div>

        {/* ── Results panel (below form) ── */}
        <div className="mt-6">
          <AnimatePresence mode="wait">
            {!generating && designs.length === 0 ? (
              <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                <EmptyCreationsPanel />
              </motion.div>
            ) : null}

            {generating && designs.length === 0 ? (
              <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <CakeBuildingAnimation />
              </motion.div>
            ) : null}

            {designs.length > 0 ? (
              <motion.div key="results" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">

                {/* Regenerating with results already on screen. CakeBuildingAnimation only covers the
                    very first generation (designs.length === 0), so without this a regenerate showed a
                    spinner in the button and nothing else for the whole wait — long enough to look
                    like the click didn't register. */}
                {generating && (
                  <div
                    className="flex items-center gap-3 rounded-xl border border-cf-purple-200 bg-cf-purple-50 px-4 py-3"
                    role="status"
                  >
                    <svg className="h-4 w-4 shrink-0 animate-spin text-cf-purple-600" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                    </svg>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-cf-purple-700">Designing another cake…</p>
                      <p className="text-[11px] text-cf-purple-600/80">
                        Your existing designs stay right here — this one gets added to them.
                      </p>
                    </div>
                  </div>
                )}


                {/* CrossFriend occasion message */}
                <div className="rounded-xl border border-cf-purple-100 bg-gradient-to-br from-cf-purple-50 to-purple-50 p-3">
                  <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.2em] text-cf-purple-500">
                    💜 A note from CrossFriend
                  </p>
                  <p className="text-xs leading-relaxed text-slate-600 italic">{cfMessage}</p>
                </div>

                {/* Horoscope quote — only present when the real backend generated one */}
                {horoscopeQuote && (
                  <div className="rounded-xl border border-indigo-100 bg-gradient-to-br from-indigo-50 to-cf-purple-50 p-3">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-500">
                      🔮 Your {effectiveZodiac.sign} Year
                    </p>
                    <p className="text-xs leading-relaxed text-slate-600 italic">{horoscopeQuote}</p>
                  </div>
                )}

                {/* Design cards — horizontal grid */}
                <div className="grid gap-4 sm:grid-cols-3">
                  {designs.map((design, index) => (
                    // Anchored so a design adopted from the gallery can be scrolled to directly.
                    <div key={design.id} id={`design-card-${design.id}`}>
                      {/* Not a <button> — DesignCard renders its own "view full
                          size" button internally, and a button can't nest
                          inside another button (invalid HTML, breaks click/
                          focus behavior). role="button" + onKeyDown keeps it
                          keyboard-accessible without the nesting. */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectDesign(design.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault()
                            handleSelectDesign(design.id)
                          }
                        }}
                        className="block w-full cursor-pointer rounded-xl text-left"
                      >
                        <DesignCard
                          design={design}
                          selected={selectedDesignId === design.id}
                          onExpand={(e) => handleExpandDesign(index, e)}
                          onVisibilityChange={handleVisibilityChange}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAcceptDesign(design.id)}
                        className="mt-2 w-full rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-700"
                      >
                        ✅ Use This Design
                      </button>
                      <PromptReveal prompt={design.compiledPrompt} compact />
                    </div>
                  ))}

                  {/* Regenerating — keep existing cards visible, show the
                      new one arriving in the next slot instead of blanking
                      the whole grid. */}
                  {generating && <CakeBuildingAnimation compact />}
                </div>

                {/* What the picture is, said where the picture is.
                    This lived in the FAQ at the bottom of the page, which is the one place a person
                    looking at their new cake will not scroll to. The expectation it sets — a brief,
                    not a photograph — is only useful before somebody orders against the image, so it
                    belongs against the image. Framed as what makes it real rather than as a
                    liability disclaimer: handmade and one of a kind is the product, not the excuse. */}
                {!generating && designs.length > 0 && (
                  <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
                    This is a design brief, not a photograph. A real person bakes it by hand, and
                    sugar has limits that pixels don&rsquo;t &mdash; so expect something close to
                    this, made properly, and one of a kind.
                  </p>
                )}

                {/* The one moment worth asking at: they described a cake and watched it appear.
                    Never on load — see the component for why one badly-timed prompt is permanent. */}
                {!generating && (
                  <div className="mt-4">
                    <PushOptIn context="studio_design_generated" />
                  </div>
                )}

                {/**
                  * The other dead end.
                  *
                  * Someone with designs on screen and none of them right — which the generator
                  * cannot tell you about, because from its side a design was produced successfully.
                  * Quiet on purpose: it sits under the cards rather than competing with them, and
                  * only becomes the main offer when the allowance has actually run out.
                  */}
                {!outOfGenerations && (
                  <div className="mt-6">
                    <RefineRequest isLoggedIn={isLoggedIn} designId={selectedDesignId} />
                  </div>
                )}

                {/* Action panel */}
                <AnimatePresence>
                  {showUsePanel && selectedDesignId && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="space-y-2 rounded-2xl border border-cf-purple-200 bg-white p-4">
                        <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
                          ✅ Great choice! What next?
                        </p>

                        <button
                          type="button"
                          onClick={() => selectedDesignId && handleAcceptDesign(selectedDesignId)}
                          className="flex w-full items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-left transition hover:bg-emerald-100"
                        >
                          <span className="mt-0.5 text-base">💰</span>
                          <div>
                            <p className="text-sm font-semibold text-emerald-800">Get a price for this cake</p>
                            <p className="text-xs text-slate-500">Choose weight, add a message, pick add-ons and see an indicative price</p>
                          </div>
                        </button>

                        <button
                          type="button"
                          disabled={sharing}
                          onClick={() => {
                            const d = designs.find((x) => x.id === selectedDesignId)
                            if (d) handleShare(d)
                          }}
                          className="flex w-full items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left transition hover:bg-slate-100 disabled:opacity-60"
                        >
                          <span className="mt-0.5 text-base">📤</span>
                          <div>
                            <p className="text-sm font-semibold text-slate-700">
                              {sharing ? "Opening…" : "Share this design"}
                            </p>
                            <p className="text-xs text-slate-500">
                              Sends the picture, so it survives being forwarded
                            </p>
                          </div>
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        {/* Price Estimator */}
        <div data-price-estimator="" className="mt-6">
          <PriceEstimator
          cakeStyle={sel.style}
          occasion={sel.occasion}
          generated={generated || designs.length > 0}
          initialTiers={sel.tiers}
          initialFlavor={sel.flavor}
          initialShape={sel.shape}
          initialWeight={sel.weight}
          initialCakeMessage={sel.cakeMessage}
          openSignal={priceEstimatorOpenSignal}
          selectedDesign={designs.find((d) => d.id === selectedDesignId) ?? null}
          onCakeSaved={setSavedProduct}
          onPincodeChange={setConfirmedPincode}
          />
        </div>

        {/* Baker Finder */}
        <div id="baker-section" className="mt-4">
          <BakerFinder
            generated={generated || designs.length > 0}
            savedProduct={savedProduct}
            onBakerChosen={() => setReachedOrder(true)}
            pincode={confirmedPincode}
            /* So the out-of-coverage state can hand over the design itself. Reuses the same
               proxied-download path as the buttons on the design cards, rather than a second
               mechanism that could drift from it. */
            onDownloadDesign={
              selectedDesignId
                ? () => {
                    const d = designs.find((x) => x.id === selectedDesignId)
                    if (d) handleDownloadImage(d)
                  }
                : undefined
            }
          />
        </div>
      </div>

      {/* Share sheet */}
      <AnimatePresence>
        {showShareSheet && selectedDesignId && (() => {
          const design = designs.find((x) => x.id === selectedDesignId)
          if (!design) return null

          const { shareable, url, isDesignUrl } = shareTargetFor(design)
          // wa.me carries no separate url field, so here the link has to live inside the text.
          const text = designShareText(
            shareable,
            { occasion: sel.occasion, style: sel.style },
            { includeUrl: url }
          )
          const waHref = `https://wa.me/?text=${encodeURIComponent(text)}`
          return (
            <motion.div
              key="share-sheet"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-4 sm:items-center"
              onClick={() => setShowShareSheet(false)}
            >
              <motion.div
                initial={{ y: 40, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 40, opacity: 0 }}
                transition={{ type: "spring", stiffness: 340, damping: 28 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl"
              >
                <p className="mb-1 text-base font-bold text-slate-900">Share this design</p>
                <p className="mb-4 text-xs text-slate-500">Share with family, friends or your baker</p>

                {/* Saving the picture is listed first because it is the only option that still works
                    after the message is forwarded — a link preview is regenerated by whoever
                    receives it, and disappears entirely once someone screenshots the chat. */}
                {design.imageUrl && (
                  <button
                    type="button"
                    onClick={() => handleDownloadImage(design)}
                    className="mb-3 flex w-full items-center gap-3 rounded-2xl border border-cf-purple-200 bg-cf-purple-50 px-5 py-3 text-sm font-semibold text-cf-purple-800 transition hover:bg-cf-purple-100"
                  >
                    <span className="text-base">📷</span>
                    Save the picture
                  </button>
                )}

                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-3 flex w-full items-center gap-3 rounded-2xl bg-green-500 px-5 py-3 text-sm font-bold text-white transition hover:bg-green-600"
                >
                  <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden="true">
                    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
                  </svg>
                  Share on WhatsApp
                </a>

                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(url).catch(() => {})
                    setShowShareSheet(false)
                  }}
                  className="mb-3 flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                >
                  <span className="text-base">🔗</span>
                  {isDesignUrl ? "Copy link to this cake" : "Copy link"}
                </button>

                {/* Said plainly rather than silently linking elsewhere. A customer who turned
                    sharing off did so because the prompt names someone, and finding out later that
                    the link went to the Studio instead is better than finding out it did not. */}
                {!isDesignUrl && (
                  <p className="mb-3 text-[11px] leading-snug text-slate-400">
                    {design.designId
                      ? "This design is private, so the link opens the Studio. Turn on sharing to link straight to the cake."
                      : "The link opens the Studio — this design has not been saved yet."}
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => setShowShareSheet(false)}
                  className="w-full rounded-2xl py-2 text-sm text-slate-400 transition hover:text-slate-600"
                >
                  Cancel
                </button>
              </motion.div>
            </motion.div>
          )
        })()}
      </AnimatePresence>

      {/* Design Lightbox */}
      <DesignLightbox
        open={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        designs={designs}
        startIndex={lightboxIndex}
        isLoggedIn={isLoggedIn}
      />
    </section>
  )
}
