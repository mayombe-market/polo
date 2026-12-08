'use client'

import { Check, X } from 'lucide-react'
import { passwordRuleResults } from '@/lib/passwordPolicy'

/**
 * Indicateur sous le champ « nouveau mot de passe » : chaque règle passe du rouge au vert
 * dès qu'elle est respectée. Champ vide → règles en gris (rien d'« erreur » avant de taper).
 * theme="dark" pour les pages toujours sombres (ex. réinitialisation du mot de passe).
 */
export function PasswordPolicyChecklist({
    password,
    className = '',
    theme = 'auto',
}: {
    password: string
    className?: string
    theme?: 'auto' | 'dark'
}) {
    const rules = passwordRuleResults(password)
    const started = password.length > 0
    const done = rules.filter(r => r.ok).length
    const allOk = done === rules.length

    const okCls = theme === 'dark' ? 'text-green-400' : 'text-green-700 dark:text-green-400'
    const koCls = theme === 'dark' ? 'text-red-400' : 'text-red-600 dark:text-red-400'
    const idleCls = theme === 'dark' ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'
    const barBg = theme === 'dark' ? 'bg-white/10' : 'bg-slate-200 dark:bg-slate-700'
    const barColor = allOk ? 'bg-green-500' : done >= 3 ? 'bg-orange-500' : 'bg-red-500'

    return (
        <div className={className}>
            <div className={`h-1.5 w-full overflow-hidden rounded-full ${barBg}`} aria-hidden>
                <div
                    className={`h-full rounded-full transition-[width,background-color] duration-300 motion-reduce:transition-none ${started ? barColor : ''}`}
                    style={{ width: `${(done / rules.length) * 100}%` }}
                />
            </div>
            <p className={`mt-2 text-xs font-bold ${allOk ? okCls : idleCls}`} aria-live="polite">
                {allOk ? 'Mot de passe solide ✓' : `Votre mot de passe doit contenir (${done}/${rules.length}) :`}
            </p>
            <ul className="mt-1.5 space-y-1 text-xs leading-snug" aria-label="Règles du mot de passe">
                {rules.map(r => {
                    const cls = r.ok ? okCls : started ? koCls : idleCls
                    const Icon = r.ok ? Check : X
                    return (
                        <li key={r.id} className={`flex items-center gap-1.5 font-semibold transition-colors duration-200 ${cls}`}>
                            <Icon size={14} strokeWidth={3} aria-hidden className="shrink-0" />
                            <span>{r.label}</span>
                            <span className="sr-only">{r.ok ? ' : respecté' : ' : manquant'}</span>
                        </li>
                    )
                })}
            </ul>
        </div>
    )
}
