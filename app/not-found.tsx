import { SearchX } from "lucide-react";

/** Any address that is not a BizPilot page (design 2026-11-19 §4.4). No data calls. */
export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-5 py-10">
      <div className="card p-6 sm:p-8">
        <div className="mb-5 flex items-center gap-2 text-sm font-semibold text-slate-500"><SearchX size={16} /> BizPilot</div>
        <h1 className="text-xl font-extrabold">Page not found</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">This page does not exist. Check the address, or go to BizPilot.</p>
        <a href="/" className="btn btn-primary mt-5 w-full sm:w-auto">Go to BizPilot</a>
      </div>
    </main>
  );
}
