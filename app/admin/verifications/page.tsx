'use client'

import { useState, useEffect, useCallback } from 'react'
import { ShieldCheck, Check, X, Loader2, Clock, Eye, ChevronDown, ChevronUp, User, Phone, MapPin, Mail, Send, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import { safeGetUser } from '@/lib/supabase-utils'
import { useRealtime } from '@/hooks/useRealtime'
import { getSupabaseBrowserClient } from '@/lib/supabase-browser'
import {
    adminGetPendingVerifications,
    adminGetAllVerifications,
    adminApproveVerification,
    adminRejectVerification,
    adminGetVendorsWithoutRequest,
    adminSendVerificationReminder,
    type WaitingVendorReminderInfo,
} from '@/app/actions/verifications'
import { formatAdminDateTime } from '@/lib/formatDateTime'
import VendorMailTracking from './VendorMailTracking'
import ShareTracking from './ShareTracking'

const supabase = getSupabaseBrowserClient()


export default function AdminVerificationsPage() {
    const [tab, setTab] = useState<'pending' | 'all' | 'mails' | 'shares'>('pending')
    const [verifications, setVerifications] = useState<any[]>([])
    const [loading, setLoading] = useState(true)
    const [processing, setProcessing] = useState<string | null>(null)
    const [rejectingId, setRejectingId] = useState<string | null>(null)
    const [rejectReason, setRejectReason] = useState('')
    const [expandedId, setExpandedId] = useState<string | null>(null)
    const [zoomImage, setZoomImage] = useState<string | null>(null)
    const [waiting, setWaiting] = useState<any[]>([])
    const [reminders, setReminders] = useState<Record<string, WaitingVendorReminderInfo>>({})
    const [remindersReady, setRemindersReady] = useState(true)
    const [brevoReady, setBrevoReady] = useState(true)
    const [sendingReminder, setSendingReminder] = useState<string | null>(null)

    const loadWaiting = useCallback(() => {
        adminGetVendorsWithoutRequest()
            .then(r => {
                setWaiting(r.vendors || [])
                setReminders(r.reminders || {})
                setRemindersReady(r.remindersReady)
                setBrevoReady(r.brevoReady)
            })
            .catch(() => {})
    }, [])

    useEffect(() => { loadWaiting() }, [loadWaiting])

    const handleSendReminder = async (vendorId: string, name: string, email: string) => {
        if (!confirm(`Envoyer maintenant un e-mail de relance à ${name} (${email}) ?`)) return
        setSendingReminder(vendorId)
        const res = await adminSendVerificationReminder(vendorId)
        setSendingReminder(null)
        if ('error' in res) toast.error(res.error)
        else {
            toast.success(`E-mail de relance émis vers ${email}`)
            loadWaiting()
        }
    }

    const fetchVerifications = async () => {
        if (tab === 'mails' || tab === 'shares') return
        setLoading(true)
        const result = tab === 'pending'
            ? await adminGetPendingVerifications()
            : await adminGetAllVerifications()
        setVerifications(result.verifications || [])
        setLoading(false)
    }

    useEffect(() => {
        fetchVerifications()
    }, [tab])

    // Realtime via shared channel
    useRealtime('verification:insert', (payload) => {
        if (tab === 'pending') fetchVerifications()
        const row = payload?.new ?? payload
        const when = row?.created_at
            ? formatAdminDateTime(row.created_at)
            : formatAdminDateTime(new Date())
        toast.info('Nouvelle demande de vérification !', {
            description: `Reçue le ${when}`,
        })
    }, [tab])

    const handleApprove = async (id: string) => {
        setProcessing(id)
        const result = await adminApproveVerification(id)
        if (result.error) {
            toast.error(result.error)
        } else {
            toast.success('Vendeur approuvé !')
            fetchVerifications()
        }
        setProcessing(null)
    }

    const handleReject = async (id: string) => {
        if (!rejectReason.trim()) {
            toast.error('Le motif de refus est obligatoire')
            return
        }
        setProcessing(id)
        const result = await adminRejectVerification(id, rejectReason)
        if (result.error) {
            toast.error(result.error)
        } else {
            toast.success('Vendeur refusé')
            setRejectingId(null)
            setRejectReason('')
            fetchVerifications()
        }
        setProcessing(null)
    }

    const getStatusBadge = (status: string) => {
        switch (status) {
            case 'pending': return <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-blue-100 dark:bg-blue-900/20 text-blue-600">En attente</span>
            case 'approved': return <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-green-100 dark:bg-green-900/20 text-green-600">Approuvé</span>
            case 'rejected': return <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-red-100 dark:bg-red-900/20 text-red-600">Refusé</span>
            default: return null
        }
    }

    return (
        <div className="max-w-4xl mx-auto p-4 md:p-8">
                {/* Header */}
                <div className="flex items-center justify-between mb-6">
                    <div>
                        <h1 className="text-2xl font-black uppercase italic tracking-tighter dark:text-white flex items-center gap-2">
                            <ShieldCheck size={24} className="text-orange-500" />
                            Vérifications vendeurs
                        </h1>
                        <p className="text-[10px] font-bold uppercase text-slate-400 tracking-widest mt-1">
                            Examiner les demandes d&apos;identité
                        </p>
                    </div>
                </div>

                {/* Vendeurs dont les pièces ne sont jamais arrivées */}
                {waiting.length > 0 && (
                    <div className="mb-6 rounded-2xl border border-amber-200 dark:border-amber-800/40 bg-amber-50 dark:bg-amber-900/10 p-4">
                        <p className="text-xs font-black uppercase text-amber-700 dark:text-amber-400 mb-1">
                            {waiting.length} vendeur{waiting.length > 1 ? 's' : ''} sans pièces envoyées
                        </p>
                        <p className="text-[11px] text-amber-700/80 dark:text-amber-300/70 mb-3">
                            Compte créé mais aucune demande reçue : relancez-les pour qu&apos;ils envoient leur pièce d&apos;identité depuis « Vérification » dans leur espace vendeur.
                        </p>
                        <p className="text-[11px] text-amber-800 dark:text-amber-300 mb-3 flex items-start gap-1.5">
                            <Send size={12} className="mt-0.5 shrink-0" />
                            {!brevoReady
                                ? 'Relances e-mail automatiques : en attente de la clé Brevo sur Vercel.'
                                : !remindersReady
                                    ? 'Relances e-mail automatiques : en attente de la migration SQL (journal des envois).'
                                    : 'Relances e-mail automatiques actives : chaque matin vers 9 h, 1, 3 puis 7 jours après l’inscription (3 au maximum).'}
                        </p>
                        <ul className="space-y-2">
                            {waiting.map(v => {
                                const name = v.shop_name || v.store_name || `${v.first_name ?? ''} ${v.last_name ?? ''}`.trim() || 'Sans nom'
                                const digits = String(v.phone || '').replace(/\D/g, '')
                                const intl = digits ? (digits.startsWith('242') ? digits : `242${digits.replace(/^0+/, '')}`) : ''
                                return (
                                    <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs bg-white dark:bg-slate-900 rounded-xl px-3 py-2">
                                        <span className="font-bold dark:text-white">{name}</span>
                                        <span className="text-slate-400">inscrit le {formatAdminDateTime(v.created_at)}</span>
                                        {v.phone && <a href={`tel:+${intl}`} className="flex items-center gap-1 text-blue-600"><Phone size={12} /> {v.phone}</a>}
                                        {intl && <a href={`https://wa.me/${intl}`} target="_blank" rel="noopener noreferrer" className="text-green-600 font-bold">WhatsApp</a>}
                                        {v.email && <a href={`mailto:${v.email}`} className="flex items-center gap-1 text-slate-500"><Mail size={12} /> {v.email}</a>}
                                        <ReminderStatus info={reminders[v.id]} hasEmail={!!v.email} />
                                        {v.email && brevoReady && remindersReady && (
                                            <button
                                                type="button"
                                                onClick={() => handleSendReminder(v.id, name, v.email)}
                                                disabled={sendingReminder === v.id}
                                                className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[11px] font-bold transition-colors disabled:opacity-60 cursor-pointer"
                                            >
                                                {sendingReminder === v.id ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                                                Relancer par e-mail
                                            </button>
                                        )}
                                    </li>
                                )
                            })}
                        </ul>
                    </div>
                )}

                {/* Tabs */}
                <div className="flex flex-wrap gap-2 mb-6">
                    {(['pending', 'all', 'mails', 'shares'] as const).map((t) => (
                        <button
                            key={t}
                            onClick={() => setTab(t)}
                            className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase transition-all ${
                                tab === t
                                    ? 'bg-orange-500 text-white'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-500 hover:bg-slate-200'
                            }`}
                        >
                            {t === 'pending' ? 'En attente' : t === 'all' ? 'Historique' : t === 'mails' ? 'E-mails vendeurs' : 'Partages'}
                        </button>
                    ))}
                </div>

                {tab === 'mails' && <VendorMailTracking />}
                {tab === 'shares' && <ShareTracking />}

                {/* Loading */}
                {(tab === 'pending' || tab === 'all') && loading && (
                    <div className="text-center py-16">
                        <Loader2 size={24} className="animate-spin mx-auto text-orange-500" />
                    </div>
                )}

                {/* Empty */}
                {(tab === 'pending' || tab === 'all') && !loading && verifications.length === 0 && (
                    <div className="text-center py-16 text-slate-400">
                        <ShieldCheck size={40} className="mx-auto mb-3 opacity-30" />
                        <p className="text-sm font-bold">
                            {tab === 'pending' ? 'Aucune demande en attente' : 'Aucun historique'}
                        </p>
                    </div>
                )}

                {/* Liste */}
                {(tab === 'pending' || tab === 'all') && !loading && verifications.map((v) => {
                    const vendor = v.vendor
                    const isExpanded = expandedId === v.id

                    return (
                        <div key={v.id} className="mb-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-100 dark:border-slate-800 overflow-hidden">
                            {/* Header card */}
                            <button
                                onClick={() => setExpandedId(isExpanded ? null : v.id)}
                                className="w-full p-4 flex items-center gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                            >
                                {/* Avatar */}
                                <div className="w-10 h-10 rounded-xl overflow-hidden flex-shrink-0 bg-gradient-to-br from-orange-400 to-red-500 flex items-center justify-center text-white font-bold text-sm">
                                    {vendor?.avatar_url ? (
                                        <img src={vendor.avatar_url} alt="" width={40} height={40} className="object-cover" loading="lazy" decoding="async" />
                                    ) : (
                                        (vendor?.first_name?.[0] || '?')
                                    )}
                                </div>

                                <div className="flex-1 min-w-0">
                                    <p className="text-sm font-bold dark:text-white truncate">
                                        {vendor?.first_name} {vendor?.last_name}
                                    </p>
                                    <p className="text-[10px] text-slate-400 truncate">
                                        {vendor?.shop_name || vendor?.store_name} — {vendor?.city || 'Ville non renseignée'}
                                    </p>
                                </div>

                                {getStatusBadge(v.status)}

                                <div className="text-[10px] text-slate-400 flex-shrink-0 text-right leading-tight">
                                    <span className="block font-semibold text-slate-500 dark:text-slate-300">
                                        {formatAdminDateTime(v.created_at)}
                                    </span>
                                </div>

                                {isExpanded ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
                            </button>

                            {/* Détails expandés */}
                            {isExpanded && (
                                <div className="px-4 pb-4 space-y-4 border-t border-slate-100 dark:border-slate-800 pt-4">
                                    <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 flex items-center gap-1.5">
                                        <Clock size={12} className="text-orange-500" />
                                        Demande reçue le {formatAdminDateTime(v.created_at)}
                                    </p>
                                    {/* Infos vendeur */}
                                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                                        <div className="flex items-center gap-1 text-slate-400">
                                            <User size={12} /> {vendor?.first_name} {vendor?.last_name}
                                        </div>
                                        <div className="flex items-center gap-1 text-slate-400">
                                            <Mail size={12} /> {vendor?.email}
                                        </div>
                                        <div className="flex items-center gap-1 text-slate-400">
                                            <Phone size={12} /> {vendor?.phone || 'N/A'}
                                        </div>
                                        <div className="flex items-center gap-1 text-slate-400">
                                            <MapPin size={12} /> {vendor?.city || 'N/A'}
                                        </div>
                                    </div>

                                    {/* Photos — recto + verso */}
                                    {(() => {
                                        const typeLabel = v.id_type === 'passport' ? 'Passeport' : v.id_type === 'permis' ? 'Permis' : 'CNI'
                                        const rectoUrl = v.id_photo_url || (v.id_type === 'passport' ? v.passport_photo_url : null) || v.cni_photo_url
                                        // verso : stocké dans cni_photo_url quand recto = id_photo_url
                                        const versoUrl = v.id_photo_url ? v.cni_photo_url : null
                                        const photoCols = (rectoUrl && versoUrl) ? 'grid-cols-2' : 'grid-cols-1'
                                        return (
                                            <div className={`grid gap-3 ${photoCols}`}>
                                                {/* Recto */}
                                                <div>
                                                    <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">
                                                        {typeLabel} — Recto
                                                    </p>
                                                    {rectoUrl ? (
                                                        <div
                                                            className="relative w-full aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 cursor-pointer hover:opacity-90 transition-opacity"
                                                            onClick={() => setZoomImage(rectoUrl)}
                                                        >
                                                            <img src={rectoUrl} alt="Recto" className="absolute inset-0 h-full w-full object-cover" loading="lazy" decoding="async" />
                                                            <div className="absolute bottom-1 right-1"><Eye size={12} className="text-white/80" /></div>
                                                        </div>
                                                    ) : (
                                                        <div className="w-full aspect-video rounded-xl border border-dashed border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-400 text-xs">Non fournie</div>
                                                    )}
                                                </div>
                                                {/* Verso (CNI / permis) */}
                                                {versoUrl && (
                                                    <div>
                                                        <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">
                                                            {typeLabel} — Verso
                                                        </p>
                                                        <div
                                                            className="relative w-full aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 cursor-pointer hover:opacity-90 transition-opacity"
                                                            onClick={() => setZoomImage(versoUrl)}
                                                        >
                                                            <img src={versoUrl} alt="Verso" className="absolute inset-0 h-full w-full object-cover" loading="lazy" decoding="async" />
                                                            <div className="absolute bottom-1 right-1"><Eye size={12} className="text-white/80" /></div>
                                                        </div>
                                                    </div>
                                                )}
                                                {/* Photo boutique (ancien format uniquement) */}
                                                {v.shop_photo_url && (
                                                    <div>
                                                        <p className="text-[10px] font-bold uppercase text-slate-400 mb-1.5">Photo boutique</p>
                                                        <div
                                                            className="relative w-full aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 cursor-pointer hover:opacity-90 transition-opacity"
                                                            onClick={() => setZoomImage(v.shop_photo_url)}
                                                        >
                                                            <img src={v.shop_photo_url} alt="Boutique" className="absolute inset-0 h-full w-full object-cover" loading="lazy" decoding="async" />
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        )
                                    })()}

                                    {/* Dossier vendeur */}
                                    <div className="bg-slate-50 dark:bg-slate-800/50 rounded-xl p-4 space-y-3">
                                        <p className="text-[10px] font-bold uppercase text-slate-400">Dossier vendeur</p>

                                        {/* RCCM (nouveau) */}
                                        {v.rccm_number && (
                                            <div>
                                                <p className="text-[10px] text-slate-400">RCCM</p>
                                                <p className="text-sm font-bold dark:text-white font-mono">🏢 {v.rccm_number}</p>
                                            </div>
                                        )}

                                        {/* NIU */}
                                        {v.niu_number && (
                                            <div className={v.rccm_number ? 'pt-3 border-t border-slate-200 dark:border-slate-700' : ''}>
                                                <p className="text-[10px] text-slate-400">NIU</p>
                                                <p className="text-sm font-bold dark:text-white font-mono">🔢 {v.niu_number}</p>
                                            </div>
                                        )}

                                        {/* Nom gérant (nouveau) ou ancien cni_name */}
                                        {(v.manager_name || v.cni_name) && (
                                            <div className="pt-3 border-t border-slate-200 dark:border-slate-700">
                                                <p className="text-[10px] text-slate-400">
                                                    Nom du gérant ({v.id_type === 'passport' ? 'passeport' : v.id_type === 'permis' ? 'permis' : 'CNI'})
                                                </p>
                                                <p className="text-sm font-bold dark:text-white">{v.manager_name || v.cni_name}</p>
                                            </div>
                                        )}

                                        {/* Adresse (nouveau) */}
                                        {v.address && (
                                            <div className="pt-3 border-t border-slate-200 dark:border-slate-700">
                                                <p className="text-[10px] text-slate-400">Adresse</p>
                                                <p className="text-sm font-bold dark:text-white">{v.address}</p>
                                                {v.address_lat && v.address_lng && (
                                                    <p className="text-[10px] text-green-500 font-mono mt-0.5">
                                                        GPS {Number(v.address_lat).toFixed(5)}, {Number(v.address_lng).toFixed(5)}
                                                    </p>
                                                )}
                                            </div>
                                        )}

                                        {/* Type de vendeur (particulier / entreprise) ou ancien Mobile Money */}
                                        {v.momo_operator && (
                                            <div className="pt-3 border-t border-slate-200 dark:border-slate-700">
                                                {(v.momo_operator === 'particulier' || v.momo_operator === 'entreprise') ? (
                                                    <>
                                                        <p className="text-[10px] text-slate-400">Type de vendeur</p>
                                                        <p className="text-sm font-bold dark:text-white capitalize">
                                                            {v.momo_operator === 'entreprise' ? '🏢 Entreprise' : '👤 Particulier'}
                                                        </p>
                                                    </>
                                                ) : (v.momo_operator === 'MTN' || v.momo_operator === 'Airtel') && v.momo_number ? (
                                                    <>
                                                        <p className="text-[10px] text-slate-400">Mobile Money (ancien format)</p>
                                                        <p className="text-sm font-bold dark:text-white">
                                                            {v.momo_operator === 'MTN' ? '🟡' : '🔴'} {v.momo_operator} — +242 {v.momo_number}
                                                        </p>
                                                        {v.momo_name && <p className="text-xs text-slate-400 mt-0.5">{v.momo_name}</p>}
                                                    </>
                                                ) : null}
                                            </div>
                                        )}
                                    </div>

                                    {/* Motif de rejet si applicable */}
                                    {v.status === 'rejected' && v.rejection_reason && (
                                        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800/30">
                                            <p className="text-xs font-bold text-red-600">Motif de refus :</p>
                                            <p className="text-xs text-red-500">{v.rejection_reason}</p>
                                        </div>
                                    )}

                                    {/* Actions (seulement pour pending) */}
                                    {v.status === 'pending' && (
                                        <div className="flex gap-3">
                                            {rejectingId === v.id ? (
                                                <div className="flex-1 space-y-2">
                                                    <input
                                                        type="text"
                                                        value={rejectReason}
                                                        onChange={(e) => setRejectReason(e.target.value)}
                                                        placeholder="Motif du refus (obligatoire)..."
                                                        className="w-full px-4 py-2 rounded-xl border border-red-200 dark:border-red-800 bg-white dark:bg-slate-800 text-sm dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/30"
                                                        autoFocus
                                                    />
                                                    <div className="flex gap-2">
                                                        <button
                                                            onClick={() => handleReject(v.id)}
                                                            disabled={processing === v.id}
                                                            className="flex-1 py-2 rounded-xl bg-red-500 text-white text-xs font-bold hover:bg-red-600 transition-colors disabled:opacity-50"
                                                        >
                                                            {processing === v.id ? <Loader2 size={14} className="animate-spin mx-auto" /> : 'Confirmer le refus'}
                                                        </button>
                                                        <button
                                                            onClick={() => { setRejectingId(null); setRejectReason('') }}
                                                            className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
                                                        >
                                                            Annuler
                                                        </button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <>
                                                    <button
                                                        onClick={() => handleApprove(v.id)}
                                                        disabled={processing === v.id}
                                                        className="flex-1 py-3 rounded-xl bg-green-500 text-white text-xs font-black uppercase hover:bg-green-600 transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
                                                    >
                                                        {processing === v.id ? <Loader2 size={14} className="animate-spin" /> : <><Check size={14} /> Approuver</>}
                                                    </button>
                                                    <button
                                                        onClick={() => setRejectingId(v.id)}
                                                        className="flex-1 py-3 rounded-xl bg-red-100 dark:bg-red-900/20 text-red-500 text-xs font-black uppercase hover:bg-red-200 transition-colors flex items-center justify-center gap-1"
                                                    >
                                                        <X size={14} /> Refuser
                                                    </button>
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    )
                })}

                {/* Modal zoom image */}
                {zoomImage && (
                    <div
                        className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
                        onClick={() => setZoomImage(null)}
                    >
                        <div className="relative w-full max-w-3xl aspect-video rounded-2xl overflow-hidden">
                            <img src={zoomImage} alt="Zoom" className="absolute inset-0 h-full w-full object-contain" loading="lazy" decoding="async" />
                        </div>
                        <button
                            onClick={() => setZoomImage(null)}
                            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center hover:bg-white/20"
                        >
                            <X size={20} />
                        </button>
                    </div>
                )}
            </div>
    )
}

const DELIVERY_LABEL: Record<string, { text: string; cls: string }> = {
    sent: { text: 'émis', cls: 'text-blue-600' },
    unknown: { text: 'émis', cls: 'text-blue-600' },
    delivered: { text: 'délivré', cls: 'text-green-600' },
    opened: { text: 'ouvert', cls: 'text-green-700' },
    clicked: { text: 'lien cliqué', cls: 'text-green-700' },
    bounced: { text: 'adresse invalide', cls: 'text-red-600' },
    blocked: { text: 'bloqué', cls: 'text-red-600' },
    spam: { text: 'signalé spam', cls: 'text-red-600' },
}

function ReminderStatus({ info, hasEmail }: { info?: WaitingVendorReminderInfo; hasEmail: boolean }) {
    if (!hasEmail) return <span className="w-full text-[11px] text-slate-400">Pas d’e-mail : relance par téléphone ou WhatsApp</span>
    if (!info) return null
    const next = info.nextAutoAt ? `Prochaine relance auto : ${formatAdminDateTime(info.nextAutoAt)}` : 'Relances auto terminées'
    if (!info.last) {
        return <span className="w-full text-[11px] text-slate-400">Aucun e-mail envoyé pour l’instant · {next}</span>
    }
    if (info.last.status === 'failed') {
        return (
            <span className="w-full text-[11px] text-red-600 flex items-center gap-1">
                <AlertTriangle size={11} /> Échec de l’envoi le {formatAdminDateTime(info.last.sent_at)}{info.last.error ? ` (${info.last.error})` : ''} · {next}
            </span>
        )
    }
    const d = DELIVERY_LABEL[info.last.delivery] ?? DELIVERY_LABEL.sent
    return (
        <span className="w-full text-[11px] text-slate-500">
            <Mail size={11} className="inline -mt-0.5 mr-1" />
            {info.count} e-mail{info.count > 1 ? 's' : ''} envoyé{info.count > 1 ? 's' : ''} · dernier le {formatAdminDateTime(info.last.sent_at)}
            {info.last.trigger === 'manual' ? ' (manuel)' : ' (auto)'} : <b className={d.cls}>{d.text}</b> · {next}
        </span>
    )
}
