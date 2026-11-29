import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, safeNextPath, verifySessionToken } from "@/lib/session";
import LoginForm from "./LoginForm";

export const metadata: Metadata = {
  title: "Sign in · CareerOS",
};

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: { next?: string };
}) {
  const next = safeNextPath(searchParams.next);
  const token = cookies().get(SESSION_COOKIE)?.value;
  const session = await verifySessionToken(token);
  if (session) redirect(next);

  return (
    <main className="min-h-screen w-full flex items-center justify-center px-4 py-10 relative overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(99,102,241,0.22),transparent_35%),radial-gradient(circle_at_80%_0%,rgba(16,185,129,0.14),transparent_30%)]" />
      <div className="relative w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-[11px] font-mono uppercase tracking-[0.18em] text-indigo-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Personal career command center
          </div>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight text-white">
            Career<span className="text-indigo-400">OS</span>
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Sign in to tailor applications, track submissions, and keep every kit version.
          </p>
        </div>

        <LoginForm next={next} />

        <p className="mt-6 text-center text-[11px] text-zinc-500">
          Sessions last 30 days on this browser. Sign out from the header when you are done.
        </p>
      </div>
    </main>
  );
}
