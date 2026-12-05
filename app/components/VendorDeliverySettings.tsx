'use client'

import { useEffect, useState } from 'react'
import { Truck, Gift, Route, Store, MapPin, Navigation, Loader2, Save, CheckCircle, AlertTriangle, Info } from 'lucide-react'
import {
    getVendorDeliverySettings,
    updateVendorDeliverySettings,
    saveVendorShopLocation,
} from '@/app/actions/vendorDelivery'
import { DELIVERY_DEFAULTS, perKmFee, type VendorDeliveryOption } from '@/lib/vendorDelivery'
import { formatNumber } from '@/lib/formatNumber'

const OPTIONS: { value: VendorDeliveryOption; title: string; text: string; Icon: typeof Gift }[] = [
    { value: 'free', title: 'Livraison gratuite', text: 'Vous livrez sans frais pour le client.', Icon: Gift },
    { value: 'per_km', title: 'Selon la distance', text: 'Prix calculé automatiquement selon la position du client.', Icon: Route },
    { value: 'none', title: 'Je ne livre pas', text: 'Le client vient récupérer sa commande chez vous.', Icon: Store },
]

const inputClass =
    'w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-sm font-medium text-slate-800 dark:text-white placeholder-slate-300 dark:placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-amber-400/40'

const labelClass = 'flex items-center gap-1.5 text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 mb-2'

function toInt(v: string): number | null {
    const t = v.trim()
    if (!t) return null
    const n = Number(t)
    return Number.isFinite(n) ? Math.round(n) : NaN
}

const fcfa = (n: number) => `${formatNumber(n)} FCFA`

export default function VendorDeliverySettings() {
    const [fetching, setFetching] = useState(true)
    const [available, setAvailable] = useState(true)
    const [option, setOption] = useState<VendorDeliveryOption | null>(null)
    const [baseFee, setBaseFee] = useState('')
    const [perKm, setPerKm] = useState('')
    const [intercity, setIntercity] = useState(false)
    const [intercityFee, setIntercityFee] = useState('')
    const [city, setCity] = useState<string | null>(null)

    const [shopPos, setShopPos] = useState<{ lat: number; lng: number } | null>(null)
    const [gpsState, setGpsState] = useState<'idle' | 'locating' | 'saving' | 'saved' | 'denied'>('idle')

    const [saving, setSaving] = useState(false)
    const [saved, setSaved] = useState(false)
    const [error, setError] = useState('')

    useEffect(() => {
        getVendorDeliverySettings().then(res => {
            setFetching(false)
            if ('error' in res) {
                setError(res.error)
                return
            }
            setAvailable(res.available)
            setOption(res.delivery_option)
            setBaseFee(res.delivery_base_fee != null ? String(res.delivery_base_fee) : '')
            setPerKm(res.delivery_fee_per_km != null ? String(res.delivery_fee_per_km) : '')
            setIntercity(res.delivers_intercity)
            setIntercityFee(res.intercity_delivery_fee != null ? String(res.intercity_delivery_fee) : '')
            setCity(res.city)
            if (res.latitude != null && res.longitude != null) setShopPos({ lat: res.latitude, lng: res.longitude })
        })
    }, [])

    const chooseOption = (value: VendorDeliveryOption) => {
        setOption(value)
        setSaved(false)
        if (value === 'per_km') {
            if (!baseFee.trim()) setBaseFee(String(DELIVERY_DEFAULTS.baseFee))
            if (!perKm.trim()) setPerKm(String(DELIVERY_DEFAULTS.perKm))
        }
    }

    const captureShopPosition = () => {
        if (!navigator.geolocation) {
            setError('La localisation n’est pas disponible sur ce téléphone ou navigateur.')
            return
        }
        setError('')
        setGpsState('locating')
        navigator.geolocation.getCurrentPosition(
            async pos => {
                const next = { lat: pos.coords.latitude, lng: pos.coords.longitude }
                setGpsState('saving')
                const res = await saveVendorShopLocation({ latitude: next.lat, longitude: next.lng })
                if ('error' in res) {
                    setGpsState('idle')
                    setError(res.error)
                    return
                }
                setShopPos(next)
                setGpsState('saved')
            },
            () => setGpsState('denied'),
            { enableHighAccuracy: true, timeout: 15000 }
        )
    }

    const base = toInt(baseFee)
    const km = toInt(perKm)
    const example =
        option === 'per_km' && base != null && km != null && !Number.isNaN(base) && !Number.isNaN(km)
            ? [2, 5, 10].map(d => ({ d, fee: perKmFee(base, km, d) }))
            : null

    const handleSave = async () => {
        setError('')
        setSaved(false)
        if (!option) {
            setError('Choisissez un mode de livraison.')
            return
        }
        const ic = toInt(intercityFee)
        if ([base, km, ic].some(v => Number.isNaN(v))) {
            setError('Les prix doivent être des nombres.')
            return
        }
        setSaving(true)
        const res = await updateVendorDeliverySettings({
            delivery_option: option,
            delivery_base_fee: base,
            delivery_fee_per_km: km,
            delivers_intercity: intercity,
            intercity_delivery_fee: ic,
        })
        setSaving(false)
        if ('error' in res) {
            setError(res.error)
        } else {
            setSaved(true)
            setTimeout(() => setSaved(false), 3000)
        }
    }

    if (fetching) {
        return (
            <div className="flex items-center justify-center py-8">
                <Loader2 size={20} className="animate-spin text-amber-500" />
            </div>
        )
    }

    return (
        <div className="space-y-5">
            <div>
                <h3 className="text-sm font-black dark:text-white uppercase tracking-wide flex items-center gap-2">
                    <Truck size={16} className="text-orange-500" /> Ma livraison
                </h3>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                    C’est vous qui livrez vos clients. Choisissez comment, le prix s’affichera au client avant de commander.
                </p>
            </div>

            {!available && (
                <div className="flex gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-500/5 border border-amber-200 dark:border-amber-500/20">
                    <Info size={14} className="text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
                    <p className="text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
                        Ces réglages seront activés très bientôt. Vous pouvez déjà enregistrer la position de votre boutique.
                    </p>
                </div>
            )}

            {/* Mode de livraison */}
            <div role="radiogroup" aria-label="Mode de livraison" className="grid gap-2 sm:grid-cols-3">
                {OPTIONS.map(({ value, title, text, Icon }) => {
                    const active = option === value
                    return (
                        <button
                            key={value}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            disabled={!available}
                            onClick={() => chooseOption(value)}
                            className={`text-left p-4 rounded-2xl border-2 transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                                active
                                    ? 'border-orange-500 bg-orange-50 dark:bg-orange-500/10'
                                    : 'border-slate-200 dark:border-slate-700 hover:border-orange-300'
                            }`}
                        >
                            <Icon size={18} className={active ? 'text-orange-500' : 'text-slate-400'} />
                            <p className="text-sm font-black text-slate-800 dark:text-white mt-2">{title}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">{text}</p>
                        </button>
                    )
                })}
            </div>

            {/* Prix selon la distance */}
            {option === 'per_km' && (
                <div className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50">
                    <div className="grid grid-cols-2 gap-3">
                        <div>
                            <label htmlFor="dlv-base" className={labelClass}>Prix de départ (FCFA)</label>
                            <input id="dlv-base" type="number" inputMode="numeric" min={0} step={100}
                                value={baseFee} onChange={e => setBaseFee(e.target.value)} className={inputClass} />
                        </div>
                        <div>
                            <label htmlFor="dlv-km" className={labelClass}>Prix par km (FCFA)</label>
                            <input id="dlv-km" type="number" inputMode="numeric" min={0} step={50}
                                value={perKm} onChange={e => setPerKm(e.target.value)} className={inputClass} />
                        </div>
                    </div>
                    {example && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                            Exemple : {example.map(e => `${e.d} km → ${fcfa(e.fee)}`).join(' · ')}
                        </p>
                    )}
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        Si le client ne partage pas sa position, la commande passe quand même avec la mention
                        « frais à convenir » : vous l’appelez pour fixer le prix.
                    </p>
                </div>
            )}

            {/* Autres villes */}
            {option && option !== 'none' && (
                <div className="space-y-3">
                    <label className="flex items-start gap-3 cursor-pointer">
                        <input
                            type="checkbox"
                            checked={intercity}
                            onChange={e => setIntercity(e.target.checked)}
                            className="mt-0.5 w-5 h-5 accent-orange-500 flex-shrink-0"
                        />
                        <span>
                            <span className="block text-sm font-bold text-slate-800 dark:text-white">Je livre aussi dans les autres villes</span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                Sinon, les clients d’une autre ville{city ? ` que ${city}` : ''} pourront seulement récupérer chez vous.
                            </span>
                        </span>
                    </label>
                    {intercity && (
                        <div>
                            <label htmlFor="dlv-intercity" className={labelClass}>Prix fixe vers une autre ville (FCFA)</label>
                            <input id="dlv-intercity" type="number" inputMode="numeric" min={0} step={500}
                                value={intercityFee} onChange={e => setIntercityFee(e.target.value)}
                                placeholder="Ex : 5000" className={inputClass} />
                        </div>
                    )}
                </div>
            )}

            {/* Position de la boutique */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <p className={labelClass}><MapPin size={11} /> Position de ma boutique</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed -mt-1">
                    Point de départ pour calculer la distance jusqu’au client. Faites-le depuis votre boutique.
                </p>
                {shopPos ? (
                    <div className="flex items-center gap-3 p-3 rounded-xl bg-green-50 dark:bg-green-500/5 border border-green-200 dark:border-green-500/20">
                        <CheckCircle size={16} className="text-green-600 flex-shrink-0" />
                        <div className="min-w-0">
                            <p className="text-xs font-black text-green-700 dark:text-green-400">
                                {gpsState === 'saved' ? 'Position enregistrée !' : 'Position enregistrée'}
                            </p>
                            <a
                                href={`https://www.google.com/maps?q=${shopPos.lat},${shopPos.lng}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] text-green-700 dark:text-green-400 underline"
                            >
                                Voir sur la carte
                            </a>
                        </div>
                    </div>
                ) : (
                    option === 'per_km' && (
                        <div className="flex gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-500/5 border border-amber-200 dark:border-amber-500/20">
                            <AlertTriangle size={14} className="text-amber-600 flex-shrink-0 mt-0.5" />
                            <p className="text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
                                Sans la position de votre boutique, le prix ne peut pas être calculé : il sera « à convenir ».
                            </p>
                        </div>
                    )
                )}
                <button
                    type="button"
                    onClick={captureShopPosition}
                    disabled={gpsState === 'locating' || gpsState === 'saving'}
                    className="w-full flex items-center justify-center gap-2 px-4 py-3 min-h-[44px] rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-black uppercase hover:border-orange-400 hover:text-orange-500 transition-colors cursor-pointer disabled:opacity-60"
                >
                    {gpsState === 'locating' || gpsState === 'saving'
                        ? <><Loader2 size={14} className="animate-spin" /> {gpsState === 'locating' ? 'Localisation…' : 'Enregistrement…'}</>
                        : <><Navigation size={14} /> {shopPos ? 'Je suis à ma boutique : mettre à jour' : 'Je suis à ma boutique : enregistrer ma position'}</>}
                </button>
                {gpsState === 'denied' && (
                    <p className="text-[11px] text-red-500 font-bold text-center">
                        Position refusée. Autorisez la localisation dans les réglages du navigateur, puis réessayez.
                    </p>
                )}
            </div>

            {error && (
                <div role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-500/5 border border-red-200 dark:border-red-500/20">
                    <AlertTriangle size={14} className="text-red-500 flex-shrink-0" />
                    <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
                </div>
            )}

            <button
                type="button"
                onClick={handleSave}
                disabled={saving || !available}
                className="w-full py-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-black text-sm uppercase tracking-wide transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
                {saving
                    ? <><Loader2 size={16} className="animate-spin" /> Enregistrement…</>
                    : saved
                        ? <><CheckCircle size={16} /> Enregistré !</>
                        : <><Save size={16} /> Enregistrer ma livraison</>}
            </button>
        </div>
    )
}
