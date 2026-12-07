'use client'

import { useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import dynamic from 'next/dynamic'
import { useAuth } from '@/hooks/useAuth'

const AuthModal = dynamic(() => import('@/app/components/AuthModal'), { ssr: false })

function LoginContent() {
    const { user } = useAuth()
    const router = useRouter()
    const params = useSearchParams()
    const next = params.get('next') || '/account'

    useEffect(() => {
        if (user) router.replace(next)
    }, [user, router, next])

    // Lien ouvert directement (e-mail, nouvel onglet) : pas de page précédente sur le site.
    // « Retour » afficherait alors une page blanche → on va vers la page demandée (ou l'accueil).
    const close = () => {
        let cameFromSite = false
        try { cameFromSite = !!document.referrer && new URL(document.referrer).origin === window.location.origin } catch { /* noop */ }
        if (cameFromSite && window.history.length > 1) router.back()
        else router.replace(user ? next : '/')
    }

    return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
            <AuthModal isOpen={true} onClose={close} nextPath={next} />
        </div>
    )
}

export default function LoginPage() {
    return (
        <Suspense>
            <LoginContent />
        </Suspense>
    )
}
