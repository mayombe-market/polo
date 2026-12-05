/**
 * MayombeLogo — logo officiel (sac « M » vert + anneau orange) + nom de la marque.
 * Image : public/logo-mark.png. Le texte s'adapte au fond clair / sombre via Tailwind dark:.
 */
export default function MayombeLogo({ className = '' }: { className?: string }) {
    return (
        <div className={`flex items-center gap-2.5 select-none ${className}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
                src="/logo-mark.png"
                alt="Mayombe Market"
                width={44}
                height={44}
                className="flex-shrink-0 w-11 h-11"
            />

            {/* ── Texte MAYOMBE / MARKET ── */}
            <div className="hidden sm:flex flex-col leading-none">
                <span className="text-[17px] font-black tracking-widest text-[#14532D] dark:text-white">
                    MAYOMBE
                </span>
                <span className="text-[9px] font-bold tracking-[0.35em] text-[#E8890C] dark:text-amber-400 mt-0.5">
                    MARKET
                </span>
            </div>
        </div>
    )
}
