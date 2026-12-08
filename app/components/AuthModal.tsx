'use client'

import { useState, useEffect, useRef } from 'react'
import { withTimeout } from '@/lib/supabase-utils'
import { NETWORK_TIMEOUT_MS } from '@/lib/networkTimeouts'
import { getSupabaseBrowserClient } from '@/lib/supabase-browser'
import ForgotPassword from '@/app/components/ForgotPassword'
import { Eye, EyeOff, Loader2, Mail, X, AlertCircle, ShoppingBag, Store } from 'lucide-react'
import { translateAuthErrorMessage } from '@/lib/authErrorMessages'
import { FEATURES } from '@/lib/featureFlags'
import { passwordPolicyError } from '@/lib/passwordPolicy'
import { PasswordPolicyChecklist } from './PasswordPolicyChecklist'

// ═══════════════════════════════════════════════
// TOAST NOTIFICATION
// ═══════════════════════════════════════════════
function Toast({ message, type, onClose }: { message: string; type: 'success' | 'error' | 'info'; onClose: () => void }) {
    const [visible, setVisible] = useState(false)
    const [exiting, setExiting] = useState(false)

    useEffect(() => {
        requestAnimationFrame(() => setVisible(true))
        const t = setTimeout(() => {
            setExiting(true)
            setTimeout(onClose, 400)
        }, 3500)
        return () => clearTimeout(t)
    }, [onClose])

    const config = {
        success: { icon: '✅', bg: 'bg-white dark:bg-slate-900', border: 'border-green-300', text: 'text-green-800 dark:text-green-300' },
        error: { icon: '❌', bg: 'bg-white dark:bg-slate-900', border: 'border-red-300', text: 'text-red-700 dark:text-red-300' },
        info: { icon: 'ℹ️', bg: 'bg-white dark:bg-slate-900', border: 'border-blue-300', text: 'text-blue-800 dark:text-blue-300' },
    }[type]

    return (
        <div
            className={`fixed top-6 left-1/2 z-[9999] flex items-center gap-3 px-5 py-3.5 rounded-2xl border backdrop-blur-xl shadow-2xl max-w-[90vw] transition-all duration-400 ${config.bg} ${config.border}`}
            style={{
                transform: `translateX(-50%) translateY(${visible && !exiting ? '0' : '-20px'})`,
                opacity: visible && !exiting ? 1 : 0,
                transition: 'all 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
        >
            <span className="text-xl">{config.icon}</span>
            <span className={`text-sm font-semibold ${config.text}`}>{message}</span>
        </div>
    )
}

// ═══════════════════════════════════════════════
// BIENVENUE (après connexion) — petit bandeau, sans bouton : on enchaîne tout seul
// ═══════════════════════════════════════════════
function SuccessScreen({ userName, onContinue }: { userName: string; onContinue: () => void }) {
    const [show, setShow] = useState(false)
    useEffect(() => {
        requestAnimationFrame(() => setShow(true))
        const t = setTimeout(onContinue, 1400)
        return () => clearTimeout(t)
    }, []) // eslint-disable-line react-hooks/exhaustive-deps

    return (
        <div
            role="status"
            aria-live="polite"
            className="fixed top-6 left-1/2 z-[9999] flex items-center gap-3 px-5 py-3.5 rounded-2xl border border-green-500/25 bg-slate-950/95 backdrop-blur-xl shadow-2xl max-w-[90vw]"
            style={{
                transform: `translateX(-50%) translateY(${show ? '0' : '-20px'})`,
                opacity: show ? 1 : 0,
                transition: 'all 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
        >
            <span className="w-7 h-7 rounded-full bg-green-500/15 flex items-center justify-center shrink-0">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M5 13l4 4L19 7" stroke="#4ADE80" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
            </span>
            <span className="text-sm font-semibold text-[#F0ECE2]">Bienvenue, {userName} !</span>
        </div>
    )
}

// ═══════════════════════════════════════════════
// CHAMP MOT DE PASSE (afficher / masquer)
// ═══════════════════════════════════════════════
function PasswordField({
    value,
    onChange,
    onKeyDown,
    isSignup,
}: {
    value: string
    onChange: (v: string) => void
    onKeyDown: (e: React.KeyboardEvent) => void
    isSignup?: boolean
}) {
    const [show, setShow] = useState(false)
    return (
        <div>
            <label htmlFor="auth-password" className="text-slate-600 dark:text-slate-400 text-xs font-bold mb-1.5 block">
                {isSignup ? 'Choisissez un mot de passe' : 'Mot de passe'}
            </label>
            <div className="relative">
                <input
                    id="auth-password"
                    type={show ? 'text' : 'password'}
                    value={value}
                    onChange={e => onChange(e.target.value)}
                    onKeyDown={onKeyDown}
                    autoComplete={isSignup ? 'new-password' : 'current-password'}
                    placeholder={isSignup ? 'Ex. : Mayombe#2026' : '••••••••'}
                    className={INPUT_CLASS + ' pr-12'}
                />
                <button
                    type="button"
                    onClick={() => setShow(!show)}
                    aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center bg-transparent border-none cursor-pointer text-slate-500 hover:text-slate-800 dark:hover:text-white"
                >
                    {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
            </div>
            {isSignup && <PasswordPolicyChecklist password={value} className="mt-2.5" />}
        </div>
    )
}

const INPUT_CLASS =
    'w-full py-3.5 px-4 rounded-xl border-[1.5px] border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white text-base outline-none transition-colors focus:border-orange-400 focus:bg-white dark:focus:bg-slate-800 placeholder:text-slate-400 box-border'

const PRIMARY_BTN =
    'w-full py-4 rounded-2xl border-none text-white text-[15px] font-bold cursor-pointer flex items-center justify-center gap-2.5 bg-orange-500 hover:bg-orange-600 shadow-lg shadow-orange-500/25 transition-colors disabled:opacity-60 disabled:cursor-wait'

const RESEND_DELAY_S = 60

// ═══════════════════════════════════════════════
// AUTH MODAL (bottom-sheet)
// ═══════════════════════════════════════════════
interface AuthModalProps {
    isOpen: boolean
    onClose: () => void
    initialMode?: 'login' | 'signup'
    nextPath?: string
}

/** Parcours « boutique » après inscription */
const VENDOR_NEXT = '/complete-profile?role=vendor'

function AuthModal({ isOpen, onClose, initialMode = 'login', nextPath }: AuthModalProps) {
    const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>(initialMode)
    /** Inscription : « Acheter » ou « Vendre » (pré-choisi si on vient de « Devenir vendeur ») */
    const [intent, setIntent] = useState<'buy' | 'sell'>(nextPath?.includes('role=vendor') ? 'sell' : 'buy')
    /** Page après confirmation de l'e-mail */
    const signupNext = intent === 'sell' ? VENDOR_NEXT : (nextPath || '/complete-profile')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [shake, setShake] = useState(false)
    const [closing, setClosing] = useState(false)
    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null)
    const [showSuccess, setShowSuccess] = useState(false)
    const [successName, setSuccessName] = useState('')
    /** Étape « tapez le code reçu par e-mail » (inscription) */
    const [codeStep, setCodeStep] = useState(false)
    const [code, setCode] = useState('')
    const [resendIn, setResendIn] = useState(0)
    /** Connexion refusée car e-mail pas encore confirmé */
    const [needsConfirm, setNeedsConfirm] = useState(false)
    const emailRef = useRef<HTMLInputElement>(null)
    const codeRef = useRef<HTMLInputElement>(null)

    const supabase = getSupabaseBrowserClient()

    // Remember me : charger l'email sauvegardé au montage
    useEffect(() => {
        const savedEmail = localStorage.getItem('mayombe_email')
        if (savedEmail) setEmail(savedEmail)
    }, [])

    useEffect(() => {
        if (isOpen) {
            setClosing(false)
            setError('')
            setLoading(false)
            setNeedsConfirm(false)
            setTimeout(() => emailRef.current?.focus(), 300)
        }
    }, [isOpen, mode])

    // Compte à rebours « Renvoyer le code »
    useEffect(() => {
        if (resendIn <= 0) return
        const t = setTimeout(() => setResendIn(n => n - 1), 1000)
        return () => clearTimeout(t)
    }, [resendIn])

    useEffect(() => {
        if (codeStep) setTimeout(() => codeRef.current?.focus(), 250)
    }, [codeStep])

    if (!isOpen && !closing) return null

    const handleClose = () => {
        setClosing(true)
        setTimeout(onClose, 300)
    }

    const triggerShake = () => {
        setShake(true)
        setTimeout(() => setShake(false), 500)
    }

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !loading) handleAuth()
    }

    const switchMode = (m: 'login' | 'signup' | 'forgot') => {
        setMode(m)
        setError('')
        setNeedsConfirm(false)
        if (m !== 'login') setPassword('')
    }

    /** Envoie (ou renvoie) le code de confirmation d'inscription. */
    const sendSignupCode = async () => {
        const { error } = await withTimeout(supabase.auth.resend({
            type: 'signup',
            email: email.trim(),
            options: { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(signupNext)}` },
        }), NETWORK_TIMEOUT_MS)
        if (error) throw error
        setResendIn(RESEND_DELAY_S)
    }

    const handleResend = async () => {
        if (resendIn > 0 || loading) return
        setLoading(true)
        setError('')
        try {
            await sendSignupCode()
            setToast({ message: `Nouveau code envoyé à ${email.trim()}`, type: 'info' })
        } catch (err: any) {
            setError(translateAuthErrorMessage(String(err?.message || '')))
        } finally {
            setLoading(false)
        }
    }

    /** Connexion refusée (e-mail non confirmé) → on envoie un code et on passe à l'étape code. */
    const handleConfirmFromLogin = async () => {
        setLoading(true)
        setError('')
        try {
            await sendSignupCode()
            setNeedsConfirm(false)
            setCodeStep(true)
        } catch (err: any) {
            setError(translateAuthErrorMessage(String(err?.message || '')))
        } finally {
            setLoading(false)
        }
    }

    const handleVerifyCode = async () => {
        const token = code.replace(/\D/g, '')
        if (token.length < 6) {
            setError('Tapez le code à 6 chiffres reçu par e-mail.')
            triggerShake()
            return
        }
        setLoading(true)
        setError('')
        try {
            const { data, error } = await withTimeout(supabase.auth.verifyOtp({
                email: email.trim(),
                token,
                type: 'signup',
            }), NETWORK_TIMEOUT_MS)
            if (error) throw error
            if (!data?.session) throw new Error('no session')
            localStorage.setItem('mayombe_email', email.trim())
            // Compte confirmé et connecté : on complète le profil (boutique si « Vendre » a été choisi)
            const wantsShop = intent === 'sell' || data.user?.user_metadata?.signup_intent === 'vendor'
            window.location.href = wantsShop ? VENDOR_NEXT : (nextPath || '/complete-profile')
        } catch (err: any) {
            const msg = String(err?.message || '').toLowerCase()
            setError(
                msg.includes('expired') || msg.includes('invalid') || msg.includes('token') || msg === 'no session'
                    ? 'Code incorrect ou expiré. Vérifiez-le ou demandez un nouveau code.'
                    : translateAuthErrorMessage(String(err?.message || '')),
            )
            triggerShake()
            setLoading(false)
        }
    }

    const handleAuth = async () => {
        // Validation client
        if (!email.trim() || !email.includes('@')) {
            setError('Entrez une adresse e-mail valide')
            triggerShake()
            return
        }
        if (mode !== 'signup' && password.length < 8) {
            setError('Le mot de passe doit faire au moins 8 caractères')
            triggerShake()
            return
        }
        const policyError = mode === 'signup' ? passwordPolicyError(password) : null
        if (policyError) {
            setError(policyError)
            triggerShake()
            return
        }

        setLoading(true)
        setError('')
        setNeedsConfirm(false)

        try {
            if (mode === 'login') {
                // CONNEXION
                const { data, error } = await withTimeout(supabase.auth.signInWithPassword({
                    email: email.trim(),
                    password,
                }), NETWORK_TIMEOUT_MS)
                if (error) throw error

                // Remember me
                localStorage.setItem('mayombe_email', email.trim())

                // Récupérer le profil pour le nom et la redirection
                let profile: any = null
                try {
                    const { data: p } = await withTimeout(supabase
                        .from('profiles')
                        .select('role, full_name, first_name, shop_name, store_name')
                        .eq('id', data.user.id)
                        .maybeSingle(), NETWORK_TIMEOUT_MS)
                    profile = p
                } catch {
                    // Profil pas encore créé ou timeout — on continue
                }

                const displayName = profile?.first_name || profile?.full_name || profile?.store_name || profile?.shop_name || email.split('@')[0]
                setSuccessName(displayName)
                setShowSuccess(true)
                handleClose()

                // Pas encore de profil → le compléter (en boutique si « Vendre » avait été choisi à l'inscription)
                localStorage.setItem(
                    '_auth_redirect_role',
                    profile?.first_name
                        ? (profile?.role || 'buyer')
                        : data.user?.user_metadata?.signup_intent === 'vendor' ? 'new_vendor' : 'new',
                )

            } else {
                // INSCRIPTION
                const callbackNext = signupNext
                const redirectUrl = `${window.location.origin}/auth/callback?next=${encodeURIComponent(callbackNext)}`
                const { data, error } = await withTimeout(supabase.auth.signUp({
                    email: email.trim(),
                    password,
                    options: {
                        emailRedirectTo: redirectUrl,
                        // Retenu avec le compte : même si le lien de l'e-mail s'ouvre ailleurs, on retrouve « Vendre »
                        data: { signup_intent: intent === 'sell' ? 'vendor' : 'buyer' },
                    }
                }), NETWORK_TIMEOUT_MS)
                if (error) throw error

                if (data?.user?.identities?.length === 0) {
                    setError('Cet e-mail a déjà un compte. Connectez-vous, ou utilisez « Mot de passe oublié ».')
                    triggerShake()
                    return
                }

                // Confirmation désactivée côté Supabase : déjà connecté
                if (data?.session) {
                    localStorage.setItem('mayombe_email', email.trim())
                    window.location.href = callbackNext
                    return
                }

                localStorage.setItem('mayombe_email', email.trim())
                setPassword('')
                setCode('')
                setResendIn(RESEND_DELAY_S)
                setCodeStep(true)
            }
        } catch (err: any) {
            console.error('Erreur auth:', err)
            const msg = (err?.message || '') as string
            if (mode === 'login' && msg.toLowerCase().includes('email not confirmed')) {
                setNeedsConfirm(true)
                setError('Votre adresse e-mail n’est pas encore confirmée.')
            } else {
                setError(translateAuthErrorMessage(msg))
            }
            triggerShake()
        } finally {
            setLoading(false)
        }
    }

    const handleSuccessContinue = () => {
        setShowSuccess(false)
        const role = localStorage.getItem('_auth_redirect_role') || 'buyer'
        localStorage.removeItem('_auth_redirect_role')

        if (role === 'new_vendor') {
            window.location.href = VENDOR_NEXT
        } else if (role === 'new') {
            // Garder le parcours demandé (ex. « Devenir vendeur » → /complete-profile?role=vendor)
            window.location.href = nextPath?.startsWith('/complete-profile') ? nextPath : '/complete-profile'
        } else if (role === 'vendor') {
            window.location.href = '/vendor/dashboard'
        } else if (role === 'admin') {
            window.location.href = '/admin/orders'
        } else if (role === 'logistician') {
            window.location.href = '/logistician/dashboard'
        } else if (role === 'comptable') {
            window.location.href = '/comptable'
        } else if (nextPath) {
            window.location.href = nextPath
        } else {
            onClose()
        }
    }

    const titles = {
        login: { title: 'Bon retour !', sub: 'Connectez-vous à votre compte Mayombe Market' },
        signup: { title: 'Créer un compte', sub: 'Gratuit, en moins d’une minute' },
        forgot: { title: 'Mot de passe oublié', sub: 'Recevez un lien pour en choisir un nouveau' },
    }

    return (
        <>
            {/* Toast */}
            {toast && <Toast {...toast} onClose={() => setToast(null)} />}

            {/* Success screen */}
            {showSuccess && (
                <SuccessScreen userName={successName} onContinue={handleSuccessContinue} />
            )}

            {/* Modal overlay */}
            {(isOpen || closing) && (
                <div
                    onClick={handleClose}
                    className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm"
                    style={{
                        opacity: closing ? 0 : 1,
                        transition: 'opacity 0.3s ease',
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="auth-title"
                        onClick={e => e.stopPropagation()}
                        className="relative bg-white dark:bg-slate-900 rounded-t-[28px] sm:rounded-[28px] px-6 pt-2 max-w-[440px] w-full max-h-[90vh] overflow-y-auto border border-slate-200 dark:border-slate-800 sm:border-b border-b-0 shadow-2xl"
                        style={{
                            transform: closing ? 'translateY(100%)' : 'translateY(0)',
                            transition: 'transform 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
                            animation: shake ? 'authShakeX 0.4s ease' : 'none',
                            paddingBottom: 'max(2rem, env(safe-area-inset-bottom, 2rem))',
                        }}
                    >
                        {/* Handle bar + fermer */}
                        <div className="w-10 h-1 rounded-full bg-slate-200 dark:bg-slate-700 mx-auto mt-2 mb-4 sm:hidden" />
                        <button
                            type="button"
                            onClick={handleClose}
                            aria-label="Fermer"
                            className="absolute right-4 top-4 w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer border-none"
                        >
                            <X size={18} />
                        </button>

                        {codeStep ? (
                            /* ── Étape code : on reste dans la fenêtre ── */
                            <div className="pt-6">
                                <div className="w-16 h-16 rounded-2xl mx-auto mb-4 bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/30 flex items-center justify-center">
                                    <Mail size={28} className="text-orange-500" />
                                </div>
                                <h2 id="auth-title" className="text-slate-900 dark:text-white text-2xl font-extrabold text-center mb-1">
                                    Vérifiez votre e-mail
                                </h2>
                                <p className="text-slate-600 dark:text-slate-400 text-sm text-center leading-relaxed mb-5">
                                    Nous avons envoyé un code à<br />
                                    <span className="font-bold text-slate-900 dark:text-white">{email.trim()}</span>
                                </p>

                                {error && <ErrorBox message={error} />}

                                <label htmlFor="auth-code" className="text-slate-600 dark:text-slate-400 text-xs font-bold mb-1.5 block">
                                    Code reçu par e-mail
                                </label>
                                <input
                                    ref={codeRef}
                                    id="auth-code"
                                    type="text"
                                    inputMode="numeric"
                                    autoComplete="one-time-code"
                                    maxLength={8}
                                    value={code}
                                    onChange={e => { setCode(e.target.value.replace(/\D/g, '').slice(0, 8)); if (error) setError('') }}
                                    onKeyDown={e => { if (e.key === 'Enter' && !loading) void handleVerifyCode() }}
                                    placeholder="123456"
                                    className={INPUT_CLASS + ' text-center text-2xl font-bold tracking-[0.4em] font-mono'}
                                />

                                <button type="button" onClick={() => void handleVerifyCode()} disabled={loading} className={PRIMARY_BTN + ' mt-4'}>
                                    {loading && <Loader2 size={18} className="animate-spin" />}
                                    {loading ? 'Vérification…' : 'Valider'}
                                </button>

                                <div className="mt-4 flex items-center justify-between text-[13px]">
                                    <button
                                        type="button"
                                        onClick={() => void handleResend()}
                                        disabled={resendIn > 0 || loading}
                                        className="bg-transparent border-none p-0 font-bold text-orange-600 dark:text-orange-400 cursor-pointer disabled:text-slate-400 disabled:cursor-default"
                                    >
                                        {resendIn > 0 ? `Renvoyer le code (${resendIn} s)` : 'Renvoyer le code'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => { setCodeStep(false); setCode(''); setError(''); setMode('signup') }}
                                        className="bg-transparent border-none p-0 font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                    >
                                        Changer d&apos;e-mail
                                    </button>
                                </div>

                                <p className="mt-5 text-xs text-slate-500 dark:text-slate-400 text-center leading-relaxed">
                                    Pas reçu ? Regardez dans les <strong>courriers indésirables (spams)</strong>.<br />
                                    Vous pouvez aussi cliquer sur le lien dans l&apos;e-mail.
                                </p>
                            </div>
                        ) : (
                        <>
                        {/* Onglets Se connecter / Créer un compte */}
                        {mode !== 'forgot' && (
                            <div role="tablist" className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800 mt-12 sm:mt-14 mb-5">
                                {(['login', 'signup'] as const).map(m => (
                                    <button
                                        key={m}
                                        type="button"
                                        role="tab"
                                        aria-selected={mode === m}
                                        onClick={() => switchMode(m)}
                                        className={`py-2.5 rounded-xl text-sm font-bold border-none cursor-pointer transition-colors ${mode === m ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm' : 'bg-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}
                                    >
                                        {m === 'login' ? 'Se connecter' : 'Créer un compte'}
                                    </button>
                                ))}
                            </div>
                        )}

                        {/* Title */}
                        <div className={`text-center mb-5 ${mode === 'forgot' ? 'pt-12' : ''}`}>
                            <h2 id="auth-title" className="text-slate-900 dark:text-white text-2xl font-extrabold mb-1">
                                {titles[mode].title}
                            </h2>
                            <p className="text-slate-500 dark:text-slate-400 text-[13px]">{titles[mode].sub}</p>
                        </div>

                        {/* Inscription : acheter ou vendre */}
                        {mode === 'signup' && (
                            <div className="mb-5">
                                <p id="auth-intent-label" className="text-slate-600 dark:text-slate-400 text-xs font-bold mb-1.5">Vous voulez…</p>
                                <div role="radiogroup" aria-labelledby="auth-intent-label" className="grid grid-cols-2 gap-2">
                                    {([
                                        { id: 'buy' as const, icon: ShoppingBag, label: 'Acheter', sub: 'Commander des produits' },
                                        { id: 'sell' as const, icon: Store, label: 'Vendre', sub: 'Ouvrir ma boutique' },
                                    ]).map(o => {
                                        const on = intent === o.id
                                        const Icon = o.icon
                                        return (
                                            <button
                                                key={o.id}
                                                type="button"
                                                role="radio"
                                                aria-checked={on}
                                                onClick={() => setIntent(o.id)}
                                                className={`flex flex-col items-center gap-1 py-3 px-2 rounded-2xl border-2 cursor-pointer transition-colors ${on
                                                    ? 'border-orange-500 bg-orange-50 dark:bg-orange-500/10'
                                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300'
                                                    }`}
                                            >
                                                <Icon size={22} className={on ? 'text-orange-600 dark:text-orange-400' : 'text-slate-400'} aria-hidden="true" />
                                                <span className={`text-sm font-extrabold ${on ? 'text-slate-900 dark:text-white' : 'text-slate-700 dark:text-slate-300'}`}>{o.label}</span>
                                                <span className="text-[11px] text-slate-500 dark:text-slate-400">{o.sub}</span>
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Erreur (login / signup) */}
                        {error && mode !== 'forgot' && <ErrorBox message={error} />}

                        {needsConfirm && mode === 'login' && (
                            <button
                                type="button"
                                onClick={() => void handleConfirmFromLogin()}
                                disabled={loading}
                                className="w-full mb-4 py-3 rounded-xl border-2 border-orange-300 dark:border-orange-500/40 bg-orange-50 dark:bg-orange-500/10 text-orange-700 dark:text-orange-300 text-sm font-bold cursor-pointer disabled:opacity-60"
                            >
                                Recevoir un code pour confirmer mon e-mail
                            </button>
                        )}

                        {mode === 'forgot' ? (
                            <div className="mb-5">
                                <ForgotPassword
                                    compact
                                    onEmailSent={(sentEmail) => {
                                        handleClose()
                                        setToast({
                                            message: `Lien de réinitialisation envoyé à ${sentEmail}`,
                                            type: 'info',
                                        })
                                    }}
                                    onBack={() => switchMode('login')}
                                />
                            </div>
                        ) : (
                        /* Champs */
                        <div className="flex flex-col gap-3.5 mb-5">
                            <div>
                                <label htmlFor="auth-email" className="text-slate-600 dark:text-slate-400 text-xs font-bold mb-1.5 block">
                                    Adresse e-mail
                                </label>
                                <input
                                    ref={emailRef}
                                    id="auth-email"
                                    type="email"
                                    inputMode="email"
                                    autoComplete="email"
                                    value={email}
                                    onChange={e => { setEmail(e.target.value); if (error) setError('') }}
                                    onKeyDown={handleKeyDown}
                                    placeholder="votre@email.com"
                                    className={INPUT_CLASS}
                                />
                            </div>

                            <PasswordField
                                value={password}
                                onChange={v => { setPassword(v); if (error) setError('') }}
                                onKeyDown={handleKeyDown}
                                isSignup={mode === 'signup'}
                            />
                        </div>
                        )}

                        {/* Mot de passe oublié */}
                        {mode === 'login' && (
                            <div className="text-right mb-5 -mt-2">
                                <button
                                    type="button"
                                    onClick={() => switchMode('forgot')}
                                    className="bg-transparent border-none text-orange-600 dark:text-orange-400 text-[13px] font-semibold cursor-pointer p-0 hover:underline"
                                >
                                    Mot de passe oublié ?
                                </button>
                            </div>
                        )}

                        {/* Bouton principal */}
                        {mode !== 'forgot' && (
                            <button type="button" onClick={handleAuth} disabled={loading} className={PRIMARY_BTN}>
                                {loading && <Loader2 size={18} className="animate-spin" />}
                                <span>
                                    {loading
                                        ? (mode === 'login' ? 'Connexion…' : 'Création…')
                                        : (mode === 'login' ? 'Se connecter' : 'Créer mon compte')
                                    }
                                </span>
                            </button>
                        )}

                        {/* Google Sign-In — affiché si activé */}
                        {FEATURES.googleSignIn && mode !== 'forgot' && (
                            <>
                                <div className="flex items-center gap-3 my-4">
                                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                                    <span className="text-[11px] text-slate-500 font-semibold">OU</span>
                                    <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                                </div>
                                <button
                                    type="button"
                                    onClick={async () => {
                                        await getSupabaseBrowserClient().auth.signInWithOAuth({
                                            provider: 'google',
                                            options: { redirectTo: `${window.location.origin}/complete-profile` },
                                        })
                                    }}
                                    className="w-full py-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-white text-sm font-semibold flex items-center justify-center gap-3 transition-colors cursor-pointer"
                                >
                                    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                                        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                                        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                                        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                                        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                                    </svg>
                                    Continuer avec Google
                                </button>
                            </>
                        )}

                        {/* Info inscription */}
                        {mode === 'signup' && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 text-center mt-4 leading-relaxed">
                                Vous recevrez un <strong>code à 6 chiffres</strong> par e-mail pour confirmer votre adresse.
                            </p>
                        )}
                        </>
                        )}
                    </div>
                </div>
            )}

            <style jsx global>{`
                @keyframes authShakeX {
                    0%, 100% { transform: translateX(0); }
                    20% { transform: translateX(-8px); }
                    40% { transform: translateX(8px); }
                    60% { transform: translateX(-5px); }
                    80% { transform: translateX(5px); }
                }
            `}</style>
        </>
    )
}

function ErrorBox({ message }: { message: string }) {
    return (
        <div role="alert" className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-500/30 rounded-xl px-3.5 py-2.5 mb-4 flex items-start gap-2">
            <AlertCircle size={16} className="text-red-600 dark:text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="text-red-700 dark:text-red-200 text-[13px] font-medium leading-snug">{message}</span>
        </div>
    )
}

export default AuthModal
