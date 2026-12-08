/* eslint-disable @typescript-eslint/no-explicit-any -- faux client de test volontairement souple */
/**
 * Faux client Supabase en mémoire pour tester les server actions sans base réelle.
 * Gère : from().select/insert/update + eq/in + maybeSingle/single, rpc(), auth.getUser().
 * Les contraintes d'unicité sont simulées via `unique` (code 23505 comme Postgres).
 */
type Row = Record<string, any>

export type FakeDb = {
    tables: Record<string, Row[]>
    unique: Record<string, string[][]>
    rpc: Record<string, (args: any) => any>
    user: { id: string } | null
}

export function makeDb(init: Partial<FakeDb> = {}): FakeDb {
    return { tables: {}, unique: {}, rpc: {}, user: null, ...init }
}

let seq = 0

export function fakeClient(db: FakeDb) {
    const from = (table: string) => {
        db.tables[table] ||= []
        const filters: Array<(r: Row) => boolean> = []
        let op: 'select' | 'insert' | 'update' = 'select'
        let payload: any = null

        const rows = () => db.tables[table].filter(r => filters.every(f => f(r)))

        const run = () => {
            if (op === 'insert') {
                const list = (Array.isArray(payload) ? payload : [payload]).map(r => ({ id: `id-${++seq}`, ...r }))
                for (const cols of db.unique[table] || []) {
                    for (const r of list) {
                        const clash = db.tables[table].some(e => cols.every(c => e[c] === r[c]))
                        if (clash) return { data: null, error: { code: '23505', message: 'duplicate' } }
                    }
                }
                db.tables[table].push(...list)
                return { data: list, error: null }
            }
            if (op === 'update') {
                const hit = rows()
                hit.forEach(r => Object.assign(r, payload))
                return { data: hit, error: null }
            }
            return { data: rows(), error: null }
        }

        const builder: any = {
            select: () => builder,
            insert: (p: any) => { op = 'insert'; payload = p; return builder },
            update: (p: any) => { op = 'update'; payload = p; return builder },
            eq: (c: string, v: any) => { filters.push(r => r[c] === v); return builder },
            in: (c: string, vs: any[]) => { filters.push(r => vs.includes(r[c])); return builder },
            is: (c: string, v: any) => { filters.push(r => (r[c] ?? null) === v); return builder },
            order: () => builder,
            limit: () => builder,
            maybeSingle: async () => { const { data } = run(); return { data: (data as Row[])[0] ?? null, error: null } },
            single: async () => { const { data } = run(); return { data: (data as Row[])[0] ?? null, error: (data as Row[])[0] ? null : { message: 'not found' } } },
            then: (resolve: any, reject: any) => Promise.resolve(run()).then(resolve, reject),
        }
        return builder
    }

    return {
        from,
        rpc: async (name: string, args: any) => {
            const fn = db.rpc[name]
            if (!fn) return { data: null, error: { message: `rpc ${name} absente` } }
            return { data: fn(args), error: null }
        },
        auth: { getUser: async () => ({ data: { user: db.user } }) },
    }
}
