import Link from 'next/link'
import ForgotPassword from '@/app/components/ForgotPassword'

export default function ForgotPasswordPage() {
    return (
        <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
            <Link
                href="/"
                className="mb-8 text-slate-600 dark:text-slate-400 text-sm font-semibold hover:text-orange-500 transition-colors no-underline"
            >
                ← Mayombe Market
            </Link>
            <ForgotPassword />
        </div>
    )
}
