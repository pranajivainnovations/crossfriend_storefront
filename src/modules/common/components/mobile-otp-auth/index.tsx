"use client"

import { useEffect, useRef, useState } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { useRouter } from "next/navigation"
import { attributionNow } from "@lib/analytics/attribution"

type Step = "mobile" | "otp" | "success"

/**
 * Signing in with a mobile number and a one-time code — the only way to sign in.
 *
 * ── Why this lives in common/ rather than the cake studio ──────────────────────────────────────
 * It was written for the studio, where signing in unlocked free designs, and the copy said so. It is
 * now the site's single sign-in surface, so the words that were true only there are props. The flow
 * itself never was studio-specific: enter a number, enter a code, get a session.
 *
 * ── Why there is no password anywhere in it ────────────────────────────────────────────────────
 * The backend issues the session in the same request that verifies the code. Nothing here computes,
 * stores or sends a credential. See AUTH_PLAN.md for what this replaced and why.
 */
interface Props {
  /** Studio-only: the free-design allowance shown as a badge. Omitted elsewhere. */
  attemptsLimit?: number
  title?: string
  subtitle?: string
  /** Shown once signed in. Defaults to something true anywhere on the site. */
  successText?: string
  /** Where to go after signing in. Omitted means stay put and re-render with the new session. */
  redirectTo?: string
}

export default function MobileOtpAuth({
  attemptsLimit,
  title = "Sign in",
  subtitle = "Just your mobile number — no password, no email",
  successText,
  redirectTo,
}: Props) {
  const router = useRouter()
  const [step, setStep] = useState<Step>("mobile")
  const [mobile, setMobile] = useState("")
  const [otp, setOtp] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [resendIn, setResendIn] = useState(0)
  // How many digits to expect. Configurable per flow in OPS, so it is read from the send
  // response rather than assumed — a hardcoded 6 here would silently disagree with the server
  // the first time someone changes it, rejecting valid codes in the browser before they are sent.
  const [otpLength, setOtpLength] = useState(6)
  const [isNewUser, setIsNewUser] = useState(false)
  const otpInputRef = useRef<HTMLInputElement>(null)

  // Resend countdown
  useEffect(() => {
    if (resendIn <= 0) return
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000)
    return () => clearTimeout(t)
  }, [resendIn])

  const sendOtp = async () => {
    setError("")
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setError("Enter a valid 10-digit mobile number")
      return
    }
    setLoading(true)
    try {
      const res = await fetch("/api/auth/otp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? "Failed to send OTP. Please try again.")
        // A 429 carries the server's own remaining cooldown. Running the countdown from that
        // rather than a local guess means the button re-enables when the backend will actually
        // accept the next request, instead of a few seconds early into another rejection.
        if (typeof data.retryAfterSeconds === "number") setResendIn(data.retryAfterSeconds)
        return
      }
      if (typeof data.otpLength === "number") setOtpLength(data.otpLength)
      setStep("otp")
      // Server-driven: the cooldown is configurable per flow in OPS, so hardcoding 30 here would
      // silently disagree with it the first time someone changes it.
      setResendIn(data.resendAfterSeconds ?? 30)
      setTimeout(() => otpInputRef.current?.focus(), 80)
    } finally {
      setLoading(false)
    }
  }

  const verifyOtp = async () => {
    setError("")
    if (!new RegExp(`^\\d{${otpLength}}$`).test(otp)) {
      setError(`Enter the ${otpLength}-digit OTP sent to your mobile`)
      return
    }
    setLoading(true)
    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mobile, otp, attribution: attributionNow() }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? "Verification failed. Please try again.")
        return
      }
      setIsNewUser(data.isNewUser)
      setStep("success")

      /**
       * A beat on the success state so the confirmation is actually seen — then the part that
       * actually signs them in on screen.
       *
       * ── Why the sign-in page leaves by a full page load ──────────────────────────────────────
       * The session is an httpOnly cookie, so nothing on this page can see it. What decides whether
       * the account area shows a dashboard or this form is `app/(main)/account/layout.tsx`, a server
       * component that reads that cookie — and it only re-reads it if the browser genuinely asks the
       * server for the route again.
       *
       * `router.push("/account")` from `/account` never does. It is a navigation to the URL already
       * in the bar, answered out of the App Router's own cache with the payload rendered moments
       * earlier — while the visitor was signed out. The result is the exact symptom this fixes: a
       * correct code, a session cookie that was set properly, and a sign-in form sitting under a
       * "Taking you to your account…" message that never resolves.
       *
       * `window.location.assign` is the one option with no cache between it and the server. The cost
       * is a full page load, at a moment when there is nothing on screen worth preserving and when
       * people expect one anyway.
       *
       * ── Why the studio still refreshes instead ───────────────────────────────────────────────
       * Signing in there happens mid-design, with the visitor's cake held in client state that a
       * document load would throw away. It has no `redirectTo` and stays where it is, and
       * `router.refresh()` is correct for it: same route, re-rendered server components, client
       * state intact. That path works today and is deliberately left alone.
       */
      setTimeout(() => {
        if (redirectTo) window.location.assign(redirectTo)
        else router.refresh()
      }, 1000)
    } finally {
      setLoading(false)
    }
  }

  return (
    // A gradient-ring wrapper (2px padding of gradient, white inner card) so this reads as the most
    // important thing on the page — it's easy to lose at the bottom of a long list of pill selectors
    // if it looks like just another card among them.
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-4 rounded-2xl bg-gradient-to-r from-cf-purple-600 via-fuchsia-500 to-cf-purple-600 p-[3px] shadow-[0_10px_30px_rgba(123,47,247,0.28)]"
    >
    <div className="rounded-[14px] bg-gradient-to-b from-white to-cf-purple-50/70 p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-base font-bold leading-snug text-slate-900">{title}</p>
          <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
        </div>
        {/* Only where there is actually an allowance to advertise. */}
        {attemptsLimit !== undefined && (
          <span className="shrink-0 rounded-full bg-gradient-to-r from-cf-purple-600 to-fuchsia-600 px-2.5 py-1 text-[10px] font-bold text-white">
            🎁 {attemptsLimit} free
          </span>
        )}
      </div>

      <AnimatePresence mode="wait">
        {/* ── Step 1: Mobile input ── */}
        {step === "mobile" && (
          <motion.div
            key="mobile"
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 10 }}
            className="space-y-2"
          >
            <div className="flex gap-2">
              <span className="flex shrink-0 items-center rounded-xl border-2 border-cf-purple-200 bg-white px-3 py-3 text-sm font-semibold text-slate-500 select-none">
                +91
              </span>
              <input
                type="tel"
                inputMode="numeric"
                maxLength={10}
                value={mobile}
                onChange={(e) => setMobile(e.target.value.replace(/\D/g, "").slice(0, 10))}
                onKeyDown={(e) => e.key === "Enter" && sendOtp()}
                placeholder="Mobile number"
                className="min-w-0 flex-1 rounded-xl border-2 border-cf-purple-200 bg-white px-3 py-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-cf-purple-400 focus:outline-none focus:ring-2 focus:ring-cf-purple-200"
              />
              <button
                type="button"
                onClick={sendOtp}
                disabled={loading || mobile.length !== 10}
                className="shrink-0 whitespace-nowrap rounded-xl bg-gradient-to-r from-cf-purple-600 to-fuchsia-600 px-4 py-3 shadow-md shadow-cf-purple-300/50 text-sm font-bold text-white transition hover:from-cf-purple-700 hover:to-purple-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? (
                  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 11-8 8z" />
                  </svg>
                ) : "Send OTP"}
              </button>
            </div>
            {error && (
              <p className="text-xs text-red-500">{error}</p>
            )}
          </motion.div>
        )}

        {/* ── Step 2: OTP input ── */}
        {step === "otp" && (
          <motion.div
            key="otp"
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 10 }}
            className="space-y-2"
          >
            <p className="text-xs text-slate-500">
              OTP sent to +91 {mobile} ·{" "}
              <button
                type="button"
                className="text-cf-purple-600 underline underline-offset-2"
                onClick={() => { setStep("mobile"); setOtp(""); setError("") }}
              >
                Change
              </button>
            </p>
            <div className="flex gap-2">
              <input
                ref={otpInputRef}
                type="tel"
                inputMode="numeric"
                maxLength={otpLength}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, otpLength))}
                onKeyDown={(e) => e.key === "Enter" && verifyOtp()}
                placeholder={`${otpLength}-digit OTP`}
                className="min-w-0 flex-1 rounded-xl border-2 border-cf-purple-200 bg-white px-3 py-3 text-sm tracking-[0.4em] text-slate-800 placeholder:tracking-normal placeholder:text-slate-400 focus:border-cf-purple-400 focus:outline-none focus:ring-2 focus:ring-cf-purple-200"
              />
              <button
                type="button"
                onClick={verifyOtp}
                disabled={loading || otp.length !== otpLength}
                className="shrink-0 whitespace-nowrap rounded-xl bg-gradient-to-r from-cf-purple-600 to-fuchsia-600 px-4 py-3 shadow-md shadow-cf-purple-300/50 text-sm font-bold text-white transition hover:from-cf-purple-700 hover:to-purple-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? (
                  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 11-8 8z" />
                  </svg>
                ) : "Verify"}
              </button>
            </div>
            {error && <p className="text-xs text-red-500">{error}</p>}
            <p className="text-xs text-slate-400">
              {resendIn > 0 ? (
                `Resend OTP in ${resendIn}s`
              ) : (
                <button
                  type="button"
                  onClick={sendOtp}
                  className="text-cf-purple-600 underline underline-offset-2"
                >
                  Resend OTP
                </button>
              )}
            </p>
          </motion.div>
        )}

        {/* ── Step 3: Success ── */}
        {step === "success" && (
          <motion.div
            key="success"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="flex items-center gap-3 rounded-xl bg-green-50 p-3 border border-green-200"
          >
            <span className="text-2xl">✅</span>
            <div>
              <p className="text-sm font-bold text-green-800">
                {isNewUser ? "Welcome to CrossFriend! 🎉" : "Welcome back! 👋"}
              </p>
              <p className="text-xs text-green-600">
                {successText ??
                  (isNewUser
                    ? attemptsLimit !== undefined
                      ? `Account created · Loading your ${attemptsLimit} free designs...`
                      : "Account created · Taking you through..."
                    : "You're signed in · Loading your session...")}
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </motion.div>
  )
}
