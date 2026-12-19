import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// La compression d'image n'existe pas sous Node : on renvoie la photo telle quelle.
vi.mock('@/lib/compressImageForUpload', () => ({
    compressImageForUpload: async (f: File) => f,
    downscaleWithCanvas: async () => null,
}))

/** Faux réseau Cloudinary : `cuts[nom]` = nombre de coupures à subir pour cette photo avant de passer. */
let cuts: Record<string, number> = {}
let sends = 0

class FakeXHR {
    status = 0
    responseText = ''
    upload: { onprogress: ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = { onprogress: null }
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    open() {}
    abort() {}
    send(form: FormData) {
        sends++
        const name = (form.get('file') as File).name
        const cut = (cuts[name] ?? 0) > 0
        if (cut) cuts[name]--
        setTimeout(() => {
            if (cut) return this.onerror?.()
            this.status = 200
            this.responseText = JSON.stringify({ secure_url: `https://img/${name}` })
            this.onload?.()
        }, 1)
    }
}

const photo = (name: string) => new File([new Uint8Array(1000)], name, { type: 'image/jpeg' })

beforeEach(() => {
    vi.resetModules()
    cuts = {}
    sends = 0
    vi.stubGlobal('XMLHttpRequest', FakeXHR)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
        cloudName: 'c', apiKey: 'k', timestamp: 1, signature: 's', folder: 'products',
    }), { status: 200 })))
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 50 })
})
afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('envoi des photos sur réseau faible', () => {
    it('réessaie tout seul après une coupure et réussit', async () => {
        const { uploadImage } = await import('@/lib/uploadImage')
        cuts = { 'a.jpg': 2 }
        const notices: Array<string | null> = []
        const p = uploadImage(photo('a.jpg'), undefined, m => notices.push(m))
        await vi.runAllTimersAsync()
        await expect(p).resolves.toMatch(/^https:\/\/img\//)
        expect(sends).toBe(3)
        expect(notices.some(n => n && /nouvel essai/.test(n))).toBe(true)
        expect(notices[notices.length - 1]).toBeNull()
    })

    it('abandonne après 4 essais avec un message clair', async () => {
        const { uploadImage } = await import('@/lib/uploadImage')
        cuts = { 'a.jpg': 4 }
        const p = uploadImage(photo('a.jpg'))
        const check = expect(p).rejects.toThrow(/Connexion perdue/)
        await vi.runAllTimersAsync()
        await check
        expect(sends).toBe(4)
    })

    it('au nouvel essai, ne renvoie pas les photos déjà arrivées', async () => {
        const { uploadImages } = await import('@/lib/uploadImage')
        const files = [photo('1.jpg'), photo('2.jpg'), photo('3.jpg')]
        // 1re publication : la photo 2 coupe 4 fois de suite (abandon), les autres passent
        cuts = { '2.jpg': 4 }
        const first = uploadImages(files)
        const check = expect(first).rejects.toThrow(/déjà envoyée/)
        await vi.runAllTimersAsync()
        await check
        const before = sends

        // 2e appui sur « Publier » : le réseau va mieux
        const second = uploadImages(files)
        await vi.runAllTimersAsync()
        const urls = await second
        expect(urls).toHaveLength(3)
        expect(urls).toEqual(['https://img/1.jpg', 'https://img/2.jpg', 'https://img/3.jpg'])
        // Seules les photos manquantes sont reparties (jamais les 3)
        expect(sends - before).toBeLessThanOrEqual(2)
        expect(sends - before).toBeGreaterThanOrEqual(1)
    })

    it('ne réessaie pas une erreur définitive (pas une image)', async () => {
        const { uploadImage } = await import('@/lib/uploadImage')
        const notImage = new File(['x'], 'doc.pdf', { type: 'application/pdf' })
        await expect(uploadImage(notImage)).rejects.toThrow(/pas une image/)
        expect(sends).toBe(0)
    })

    it('garde l’ordre des photos', async () => {
        const { uploadImages } = await import('@/lib/uploadImage')
        const files = [photo('1.jpg'), photo('2.jpg'), photo('3.jpg'), photo('4.jpg')]
        const p = uploadImages(files)
        await vi.runAllTimersAsync()
        expect(await p).toEqual(['https://img/1.jpg', 'https://img/2.jpg', 'https://img/3.jpg', 'https://img/4.jpg'])
    })
})
